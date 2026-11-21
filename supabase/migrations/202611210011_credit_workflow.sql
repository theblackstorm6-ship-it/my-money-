-- Credit workflow reliability. Additive; no financial data reset or automatic history conversion.
begin;
set local lock_timeout='5s';
do $$begin
 if to_regprocedure('public.salary_command_v9(uuid,text,jsonb)') is null then raise exception 'Apply migration 010 first';end if;
 if to_regprocedure('public.credit_workflow_command(uuid,text,jsonb)') is not null then raise exception 'Migration 011 already installed';end if;
end$$;
alter table public.credit_events add column category text check(category is null or length(category)<=80);
alter table public.card_statements add column bank_reported boolean;
alter table public.card_statements add column minimum_minor bigint check(minimum_minor is null or minimum_minor>=0 and minimum_minor<=closing_minor::numeric);

-- Keep the existing view shape and legacy calculation. Bank-reported rows use actual payment dates.
create or replace view public.statement_balances with(security_invoker=true) as
select s.id,s.user_id,s.account_id,s.start_date,s.end_date,s.due_date,s.closing_minor,s.included_payment_ids,s.created_at,
 case when coalesce(s.bank_reported,false) then
 greatest(s.closing_minor::numeric-coalesce((select sum(le.amount_minor) from public.ledger_entries le join public.transactions t on t.id=le.transaction_id join public.accounts a on a.id=t.source_id left join public.credit_events ce on ce.transaction_id=t.id and ce.user_id=s.user_id and ce.kind='repayment' where le.user_id=s.user_id and le.account_id=s.account_id and le.amount_minor>0 and t.user_id=s.user_id and t.kind='transfer' and a.kind in('cash','bank') and coalesce(ce.event_date,(t.created_at at time zone 'Africa/Cairo')::date)>=s.end_date and t.id<>all(s.included_payment_ids) and not coalesce(ce.cancelled,false) and not exists(select 1 from public.journal_reversals j where j.user_id=s.user_id and j.original_id=t.id)),0),0)::text
 else greatest(s.closing_minor::numeric-coalesce((select sum(e.amount_minor) from public.ledger_entries e join public.transactions t on t.id=e.transaction_id where e.account_id=s.account_id and e.amount_minor>0 and t.kind='transfer' and (t.created_at at time zone 'Africa/Cairo')::date>=s.end_date and t.id<>all(s.included_payment_ids) and not exists(select 1 from public.journal_reversals j where j.original_id=t.id)),0),0)::text end remaining_minor
from public.card_statements s;

create function public.credit_event_token(p_id uuid) returns text language sql stable set search_path='' as $$
 select md5(to_jsonb(e)::text||coalesce((select jsonb_agg(to_jsonb(d) order by d.id)::text from public.credit_due_state d where d.user_id=auth.uid() and d.event_id=e.id),'[]')||coalesce((select jsonb_agg(to_jsonb(c) order by c.id)::text from public.credit_events c where c.user_id=auth.uid() and c.reference_id=e.id),'[]')||coalesce((select max(end_date)::text from public.card_statements where user_id=auth.uid() and account_id=e.card_id),'')||coalesce((select notes from public.financial_notes where user_id=auth.uid() and entity='credit_event' and target_id=e.id and scope='forward' and effective_from='0001-01-01'),'')) from public.credit_events e where e.user_id=auth.uid() and e.id=p_id;
$$;
revoke all on function public.credit_event_token(uuid) from public,anon,authenticated;

create function public.credit_card_details(p_card_id uuid,p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();profile jsonb;ev jsonb;events jsonb:='[]';e public.credit_events%rowtype;paid numeric;refunded numeric;locked boolean;dues jsonb;st jsonb;closing date;today date:=(now() at time zone 'Africa/Cairo')::date;mo date;endmo date;sd integer;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'CW_INVALID';end if;
 select to_jsonb(p) into profile from public.credit_profile_state p where p.user_id=uid and p.card_id=p_card_id;
 if profile is null then raise exception 'CW_UNAVAILABLE';end if;
 mo:=date_trunc('month',today)::date;sd:=(profile->>'statement_day')::int;endmo:=(mo+interval '1 month - 1 day')::date;
 closing:=mo+least(sd,extract(day from endmo)::int)-1;
 if closing<today then mo:=(mo+interval '1 month')::date;closing:=mo+least(sd,extract(day from mo+interval '1 month - 1 day')::int)-1;end if;
 select to_jsonb(s)||jsonb_build_object('remaining_minor',(select remaining_minor from public.statement_balances where id=s.id and user_id=uid))
 into st from public.card_statements s where s.user_id=uid and s.account_id=p_card_id order by s.end_date desc,s.created_at desc limit 1;
 for e in select * from public.credit_events where user_id=uid and card_id=p_card_id order by created_at desc,id limit 50 offset p_offset loop
  select coalesce(sum(paid_minor::numeric),0) into paid from public.credit_due_state where user_id=uid and event_id=e.id;
  select coalesce(sum(amount_minor),0) into refunded from public.credit_events where user_id=uid and reference_id=e.id and kind='refund' and not cancelled;
  locked:=paid>0 or refunded>0 or e.legacy_obligation_id is not null or exists(select 1 from public.salary_payments where user_id=uid and card_event_id=e.id and not voided) or exists(select 1 from public.card_statements where user_id=uid and account_id=p_card_id and end_date>=e.event_date);
  select coalesce(jsonb_agg(to_jsonb(d) order by due_date,sequence),'[]') into dues from public.credit_due_state d where user_id=uid and event_id=e.id and not cancelled and gross_minor::numeric>0;
  ev:=to_jsonb(e)||jsonb_build_object('paid_minor',paid::text,'refunded_minor',refunded::text,'net_minor',greatest(e.amount_minor-refunded,0)::text,'protected',locked,'dues',dues,
    'notes',coalesce((select notes from public.financial_notes where user_id=uid and entity='credit_event' and target_id=e.id and scope='forward' and effective_from='0001-01-01'),''),'funding_account_id',(select source_id from public.transactions where id=e.transaction_id and user_id=uid),'fingerprint',public.credit_event_token(e.id));
  events:=events||jsonb_build_array(ev);
 end loop;
 return jsonb_build_object('version',11,'profile',profile,'next_closing',closing,'next_due',(select min(due_date) from (select due_date from public.credit_due_state where user_id=uid and card_id=p_card_id and not cancelled and remaining_minor::numeric>0 union all select (profile->>'opening_due')::date where (profile->>'unallocated_remaining_minor')::numeric>0) q),'statement',st,'events',events,'as_of',today);
end$$;
revoke all on function public.credit_card_details(uuid,integer) from public,anon;
grant execute on function public.credit_card_details(uuid,integer) to authenticated;

create function public.credit_event_details(p_event_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.credit_events%rowtype;n integer;result jsonb;begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 select * into e from public.credit_events where id=p_event_id and user_id=auth.uid();if not found then raise exception 'CW_UNAVAILABLE';end if;
 select count(*) into n from public.credit_events where user_id=auth.uid() and card_id=e.card_id and (created_at>e.created_at or created_at=e.created_at and id<e.id);
 select value into result from jsonb_array_elements(public.credit_card_details(e.card_id,n)->'events') where value->>'id'=e.id::text;
 return result;
end$$;
revoke all on function public.credit_event_details(uuid) from public,anon;
grant execute on function public.credit_event_details(uuid) to authenticated;

-- Preserve categories for legacy credit forms too, including cash advances and replacements.
alter function public.salary_command(uuid,text,jsonb) rename to salary_command_v10;
revoke all on function public.salary_command_v10(uuid,text,jsonb) from public,anon,authenticated;
create function public.salary_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb;cat text;begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_data ? 'category' and (jsonb_typeof(p_data->'category') is distinct from 'string' or length(p_data->>'category')>80) then raise exception 'CW_CATEGORY';end if;
 r:=public.salary_command_v10(p_key,p_action,p_data);
 if p_action in('credit_advance','credit_purchase','credit_installment','credit_event_replace') then
  if p_data ? 'category' then cat:=nullif(trim(p_data->>'category'),'');
  elsif p_action='credit_event_replace' then select category into cat from public.credit_events where id=(p_data->>'event_id')::uuid and user_id=auth.uid();end if;
  update public.credit_events set category=cat where id=(r->>'id')::uuid and user_id=auth.uid();
 end if;return r;
end$$;
revoke all on function public.salary_command(uuid,text,jsonb) from public,anon;
grant execute on function public.salary_command(uuid,text,jsonb) to authenticated;

create function public.credit_workflow_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();old public.operation_requests%rowtype;req jsonb;result jsonb;e public.credit_events%rowtype;info jsonb;profile public.credit_profiles%rowtype;card uuid;amount bigint;fees bigint;memo text;v_title text;day date;first_due date;periods integer;paid numeric;refunded bigint;net bigint;locked boolean;statement_locked boolean;linked boolean;sid uuid;target uuid;remaining bigint;cutoff date;previous jsonb;data jsonb;st_start date;st_end date;st_due date;st_amount bigint;minimum bigint;effect text;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_key is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'CW_INVALID';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));req:=jsonb_build_array('credit_workflow',p_action,p_data);
 select * into old from public.operation_requests where user_id=uid and key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 if p_action in('edit','cancel','refund','stop') then
  select * into e from public.credit_events where user_id=uid and id=(p_data->>'event_id')::uuid and not cancelled;
  if not found then raise exception 'CW_UNAVAILABLE';end if;card:=e.card_id;
  select coalesce(sum(paid_minor::numeric),0) into paid from public.credit_due_state where user_id=uid and event_id=e.id;
  select coalesce(sum(amount_minor),0) into refunded from public.credit_events where user_id=uid and reference_id=e.id and kind='refund' and not cancelled;
  statement_locked:=exists(select 1 from public.card_statements where user_id=uid and account_id=card and end_date>=e.event_date);
  linked:=e.legacy_obligation_id is not null or exists(select 1 from public.salary_payments where user_id=uid and card_event_id=e.id and not voided);
  locked:=paid>0 or refunded>0 or linked or statement_locked;
  if p_data->>'expected' is null or p_data->>'expected'<>public.credit_event_token(e.id) then raise exception 'CW_STALE';end if;
  previous:=to_jsonb(e);net:=e.amount_minor-refunded;
 else card:=(p_data->>'card_id')::uuid;end if;
 select * into profile from public.credit_profiles where user_id=uid and card_id=card;
 if not found or not exists(select 1 from public.accounts where user_id=uid and id=card and archived_at is null) then raise exception 'CW_UNAVAILABLE';end if;
 if p_data ? 'notes' and (jsonb_typeof(p_data->'notes') is distinct from 'string' or length(p_data->>'notes')>4000) then raise exception 'CW_NOTES';end if;
 if length(coalesce(p_data->>'category',''))>80 then raise exception 'CW_CATEGORY';end if;
 day:=coalesce((p_data->>'date')::date,(now() at time zone 'Africa/Cairo')::date);
 if day>(now() at time zone 'Africa/Cairo')::date then raise exception 'CW_FUTURE';end if;
 amount:=(p_data->>'amount_minor')::bigint;v_title:=trim(coalesce(p_data->>'title',e.title));periods:=coalesce((p_data->>'periods')::int,case when e.kind='installment' then e.periods else 1 end,1);
 if periods not between 1 and 120 then raise exception 'CW_PERIODS';end if;
 if p_action in('purchase','installment','repay') then
  if amount is null or amount<=0 or amount>1000000000000 then raise exception 'CW_AMOUNT';end if;
  if p_action='repay' and not exists(select 1 from public.accounts where user_id=uid and id=(p_data->>'account_id')::uuid and archived_at is null and kind in('cash','bank')) then raise exception 'CW_ACCOUNT';end if;
  if p_action<>'repay' and (length(v_title) not between 1 and 120 or v_title is null) then raise exception 'CW_TITLE';end if;
  fees:=coalesce((p_data->>'fee_minor')::bigint,0)+coalesce((p_data->>'interest_minor')::bigint,0);
  if fees<0 or coalesce((p_data->>'fee_minor')::bigint,0)<0 or coalesce((p_data->>'interest_minor')::bigint,0)<0 then raise exception 'CW_FEES';end if;
  first_due:=coalesce((p_data->>'first_due')::date,public.billing_date(day,profile.statement_day,profile.due_day,profile.due_offset));
  if first_due<day then raise exception 'CW_DUE';end if;
  data:=p_data||jsonb_build_object('card_id',card,'date',day,'title',v_title,'amount_minor',amount+case when p_action='installment' then fees else 0 end,'first_due',first_due,'periods',case when p_action='installment' then periods else 1 end,'allow_credit',coalesce((p_data->>'allow_credit')::boolean,false));
  result:=public.salary_command(gen_random_uuid(),case p_action when 'repay' then 'credit_repay' when 'installment' then 'credit_installment' else 'credit_purchase' end,data);
  target:=(result->>'id')::uuid;
  update public.credit_events set category=nullif(trim(p_data->>'category'),''),fee_minor=case when p_action='installment' then fees else fee_minor end where id=target and user_id=uid;
  effect:='created';
 elsif p_action='statement' then
  st_start:=(p_data->>'start_date')::date;st_end:=(p_data->>'end_date')::date;st_due:=(p_data->>'due_date')::date;st_amount:=(p_data->>'amount_minor')::bigint;minimum:=(p_data->>'minimum_minor')::bigint;
  if st_start is null or st_end is null or st_due is null or st_start>st_end or st_end>(now() at time zone 'Africa/Cairo')::date or st_due<=st_end or st_amount is null or st_amount<0 or st_amount>1000000000000 or minimum<0 or minimum>st_amount then raise exception 'CW_STATEMENT';end if;
  if exists(select 1 from public.card_statements where user_id=uid and account_id=card and daterange(start_date,end_date,'[]')&&daterange(st_start,st_end,'[]')) then raise exception 'CW_OVERLAP';end if;
  insert into public.card_statements(user_id,account_id,start_date,end_date,due_date,closing_minor,included_payment_ids,bank_reported,minimum_minor)
  values(uid,card,st_start,st_end,st_due,st_amount::text,array(select t.id from public.transactions t join public.accounts a on a.id=t.source_id left join public.credit_events ce on ce.transaction_id=t.id and ce.user_id=uid and ce.kind='repayment' where t.user_id=uid and t.destination_id=card and t.kind='transfer' and a.kind in('cash','bank') and coalesce(ce.event_date,(t.created_at at time zone 'Africa/Cairo')::date)<=st_end),true,minimum) returning id into target;
  effect:='statement_recorded';
 elsif p_action in('edit','cancel','refund','stop') then
  if p_action='edit' then
   if length(v_title) not between 1 and 120 or v_title is null or amount is null or amount<0 or amount>1000000000000 then raise exception 'CW_AMOUNT';end if;
   if e.kind in('purchase','installment','opening') then
    if e.kind='opening' and amount<>net then raise exception 'CW_OPENING_AMOUNT';end if;
    if day<>e.event_date and statement_locked then raise exception 'CW_CLOSED_DATE';end if;
    first_due:=coalesce((p_data->>'first_due')::date,case when e.kind='purchase' and day<>e.event_date then public.billing_date(day,profile.statement_day,profile.due_day,profile.due_offset) else e.first_due end);
    if e.kind<>'opening' and not locked and (amount<>net or day<>e.event_date or periods<>e.periods or first_due is distinct from e.first_due) then
     if amount<=0 then raise exception 'CW_AMOUNT';end if;
     perform public.salary_command(gen_random_uuid(),'credit_cancel',jsonb_build_object('event_id',e.id));
     result:=public.salary_command(gen_random_uuid(),case e.kind when 'installment' then 'credit_installment' else 'credit_purchase' end,p_data||jsonb_build_object('card_id',card,'amount_minor',amount,'date',day,'title',v_title,'periods',periods,'first_due',first_due));
     target:=(result->>'id')::uuid;effect:='replaced';
     update public.credit_events set fee_minor=e.fee_minor where id=target and user_id=uid;
    elsif amount<net then
     result:=public.salary_command(gen_random_uuid(),'credit_refund',jsonb_build_object('event_id',e.id,'amount_minor',net-amount,'date',(now() at time zone 'Africa/Cairo')::date));target:=e.id;effect:='refunded';
    elsif amount>net or periods<>e.periods or p_data ? 'first_due' and first_due is distinct from e.first_due then
     cutoff:=date_trunc('month',now() at time zone 'Africa/Cairo')::date;
     if not(p_data ? 'periods') then select greatest(count(*),1)::integer into periods from public.credit_due_state where user_id=uid and event_id=e.id and remaining_minor::numeric>0 and due_date>=cutoff;end if;
     first_due:=coalesce((p_data->>'first_due')::date,(select min(due_date) from public.credit_due_state where user_id=uid and event_id=e.id and remaining_minor::numeric>0 and due_date>=cutoff),public.billing_date((now() at time zone 'Africa/Cairo')::date,profile.statement_day,profile.due_day,profile.due_offset));
     if first_due<cutoff or e.kind<>'opening' and first_due<e.event_date then raise exception 'CW_DUE';end if;
     result:=public.salary_command(gen_random_uuid(),'credit_correct',jsonb_build_object('event_id',e.id,'amount_minor',amount+refunded,'periods',periods,'from_month',cutoff,'first_due',first_due,'title',v_title));target:=e.id;effect:='corrected';
    else target:=e.id;effect:='metadata';end if;
    update public.credit_events set title=v_title,event_date=day,category=nullif(trim(p_data->>'category'),'') where id=target and user_id=uid;
   elsif e.kind in('repayment','refund','cash_advance') then
    if amount=e.amount_minor and day=e.event_date and (e.kind<>'repayment' or (p_data->>'account_id')::uuid=(select source_id from public.transactions where id=e.transaction_id and user_id=uid)) then target:=e.id;effect:='metadata';
    else
     result:=public.salary_command(gen_random_uuid(),'credit_event_replace',p_data||jsonb_build_object('event_id',e.id,'card_id',card,'date',day,'title',v_title));target:=(result->>'id')::uuid;effect:='replaced';
     if e.kind='repayment' then update public.card_statements set included_payment_ids=array_append(included_payment_ids,(select transaction_id from public.credit_events where id=target and user_id=uid)) where user_id=uid and account_id=card and e.transaction_id=any(included_payment_ids) and day<=end_date;end if;
    end if;
    update public.credit_events set title=v_title,category=nullif(trim(p_data->>'category'),'') where id=target and user_id=uid;
   else raise exception 'CW_AUDIT_EVENT';end if;
  elsif p_action in('cancel','stop') then
   if e.kind='opening' and (paid>0 or linked) then raise exception 'CW_OPENING_AMOUNT';end if;
   if p_data->>'confirmed' is distinct from 'true' then raise exception 'CW_CONFIRM';end if;
   if e.kind in('purchase','installment') and (locked or p_action='stop') then
    select coalesce(sum(remaining_minor::numeric),0)::bigint into remaining from public.credit_due_state where user_id=uid and event_id=e.id;
    amount:=case when p_action='stop' then least(remaining,net) else net end;
    if amount<=0 then raise exception 'CW_ALREADY_SETTLED';end if;
    result:=public.salary_command(gen_random_uuid(),'credit_refund',jsonb_build_object('event_id',e.id,'amount_minor',amount,'date',day));target:=(result->>'id')::uuid;effect:='refunded';
   else
    result:=public.salary_command(gen_random_uuid(),'credit_cancel',jsonb_build_object('event_id',e.id));target:=e.id;effect:='reversed';
   end if;
  else
   if e.kind not in('purchase','installment') or amount is null or amount<=0 or amount>net then raise exception 'CW_REFUND';end if;
   result:=public.salary_command(gen_random_uuid(),'credit_refund',jsonb_build_object('event_id',e.id,'amount_minor',amount,'date',day));target:=(result->>'id')::uuid;effect:='refunded';
  end if;
 end if;
 if target is null then raise exception 'CW_INVALID';end if;
 if p_data ? 'notes' then perform public.save_financial_note(case when p_action='statement' then 'statement' else 'credit_event' end,target,p_data->>'notes');end if;
 perform public.assert_financial_integrity(uid);
 if exists(select 1 from public.credit_due_state where user_id=uid and paid_minor::numeric>gross_minor::numeric) then raise exception 'CW_ALLOCATION';end if;
 result:=coalesce(result,'{}'::jsonb)||jsonb_build_object('id',target,'effect',effect,'before',previous);
 insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,req,result);return result;
end$$;
revoke all on function public.credit_workflow_command(uuid,text,jsonb) from public,anon;
grant execute on function public.credit_workflow_command(uuid,text,jsonb) to authenticated;

alter function public.salary_snapshot(date,jsonb) rename to salary_snapshot_v10;
revoke all on function public.salary_snapshot_v10(date,jsonb) from public,anon,authenticated;
create function public.salary_snapshot(p_month date,p_scenario jsonb default null) returns jsonb language plpgsql stable security definer set search_path='' as $$begin return public.salary_snapshot_v10(p_month,p_scenario)||'{"credit_workflow_version":11}'::jsonb;end$$;
revoke all on function public.salary_snapshot(date,jsonb) from public,anon;
grant execute on function public.salary_snapshot(date,jsonb) to authenticated;

alter function public.export_finance() rename to export_finance_v10;
revoke all on function public.export_finance_v10() from public,anon,authenticated;
create function public.export_finance() returns jsonb language plpgsql stable security definer set search_path='' as $$begin return jsonb_set(public.export_finance_v10(),'{schema_version}','11');end$$;
revoke all on function public.export_finance() from public,anon;
grant execute on function public.export_finance() to authenticated;
alter function public.data_command(uuid,text,jsonb) rename to data_command_v10;
revoke all on function public.data_command_v10(uuid,text,jsonb) from public,anon,authenticated;
create function public.data_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$declare payload jsonb;converted text;begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_action='restore' then
  if p_data->>'payload_text' is null or octet_length(p_data->>'payload_text')>20000000 or encode(sha256(convert_to(p_data->>'payload_text','UTF8')),'hex') is distinct from p_data->>'sha256' then raise exception 'Invalid backup checksum or size';end if;
  payload:=(p_data->>'payload_text')::jsonb;
  if payload->>'schema_version'='11' then converted:=jsonb_set(payload,'{schema_version}','10')::text;p_data:=jsonb_build_object('payload_text',converted,'sha256',encode(sha256(convert_to(converted,'UTF8')),'hex'));end if;
 end if;
 return public.data_command_v10(p_key,p_action,p_data);
end$$;
revoke all on function public.data_command(uuid,text,jsonb) from public,anon;
grant execute on function public.data_command(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
