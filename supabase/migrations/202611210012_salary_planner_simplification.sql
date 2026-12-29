-- Additive salary-planner compatibility. Never resets user finances or rewrites old channels.
begin;
set local lock_timeout='5s';
do $$begin
 if to_regprocedure('public.credit_workflow_command(uuid,text,jsonb)') is null then raise exception 'Apply migration 011 first';end if;
 if to_regprocedure('public.credit_event_token(uuid)') is null or to_regprocedure('public.credit_card_details(uuid,integer)') is null or to_regprocedure('public.credit_event_details(uuid)') is null
 or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='credit_events' and column_name='category')
 or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='card_statements' and column_name='bank_reported')
 or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='card_statements' and column_name='minimum_minor') then raise exception 'Migration 011 is incomplete; stop and inspect before proceeding';end if;
 if to_regprocedure('public.planner_clearing(text)') is not null then raise exception 'Migration 012 already installed';end if;
end$$;
alter table public.accounts drop constraint accounts_kind_check;
alter table public.accounts add constraint accounts_kind_check check(kind in('cash','bank','credit_card','income','expense','equity','debt_liability','receivable','association_asset','settlement_clearing'));
alter table public.accounts add column planner_channel text check(planner_channel is null or kind='settlement_clearing' and planner_channel in('cash','debit'));
create unique index planner_channel_account on public.accounts(user_id,planner_channel) where planner_channel is not null;
alter table public.credit_events add column settlement_channel text check(settlement_channel is null or settlement_channel in('cash','debit'));
alter table public.salary_payments add column payment_date date;
alter table public.obligation_payments add column payment_date date;
alter table public.credit_profiles drop constraint credit_profiles_due_offset_check;
alter table public.credit_profiles add constraint credit_profiles_due_offset_check check(due_offset>=0);
-- A selected recurring date, not a bank-specific rule. Existing 0..3 month rules are unchanged.
create or replace function public.billing_date(p_date date,p_close integer,p_day integer,p_offset integer) returns date language plpgsql immutable set search_path='' as $$
declare m date;closing date;due date;begin
 if p_date is null or p_close not between 1 and 31 or p_day not between 1 and 31 or p_offset is null or p_offset<0 then raise exception 'Invalid billing rule';end if;
 m:=date_trunc('month',p_date)::date;closing:=m+least(p_close,extract(day from m+interval '1 month - 1 day')::int)-1;
 if p_date>closing then m:=(m+interval '1 month')::date;end if;
 m:=(m+make_interval(months=>p_offset))::date;due:=m+least(p_day,extract(day from m+interval '1 month - 1 day')::int)-1;
 if due<p_date then raise exception 'Due date precedes purchase; change billing offset or override';end if;return due;
end$$;

create function public.planner_clearing(p_channel text) returns uuid language plpgsql set search_path='' as $$
declare aid uuid;begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_channel not in('cash','debit') or p_channel is null then raise exception 'PL_CHANNEL';end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 select id into aid from public.accounts where user_id=auth.uid() and planner_channel=p_channel;
 if aid is null then insert into public.accounts(user_id,name,kind,planner_channel) values(auth.uid(),'Internal planner settlement: '||p_channel,'settlement_clearing',p_channel) returning id into aid;end if;
 -- No opening journal, fake funding or balance transfer is created. This is not a wallet asset.
 return aid;
end$$;
revoke all on function public.planner_clearing(text) from public,anon,authenticated;

-- A real recorded repayment uses the same allocation rules and exactly one balanced journal.
alter function public.credit_mutate(uuid,text,jsonb) rename to credit_mutate_v11;
revoke all on function public.credit_mutate_v11(uuid,text,jsonb) from public,anon,authenticated;
create function public.credit_mutate(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql set search_path='' as $$
declare uid uuid:=auth.uid();aid uuid:=(p_data->>'account_id')::uuid;card uuid:=(p_data->>'card_id')::uuid;amount bigint:=(p_data->>'amount_minor')::bigint;tid uuid;eid uuid;channel text;day date;balance numeric;leftover bigint;part bigint;d record;profile public.credit_profiles%rowtype;
begin
 if p_action<>'credit_repay' or not exists(select 1 from public.accounts where id=aid and user_id=uid and kind='settlement_clearing') then return public.credit_mutate_v11(p_key,p_action,p_data);end if;
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 select planner_channel into channel from public.accounts where id=aid and user_id=uid;
 select * into profile from public.credit_profiles where card_id=card and user_id=uid;
 if not found then raise exception 'CW_UNAVAILABLE';end if;
 day:=coalesce((p_data->>'date')::date,(now() at time zone 'Africa/Cairo')::date);
 if day>(now() at time zone 'Africa/Cairo')::date then raise exception 'CW_FUTURE';end if;
 if amount is null or amount<=0 or amount>1000000000000 then raise exception 'CW_AMOUNT';end if;
 select -balance_minor::numeric into balance from public.account_balances where id=card and user_id=uid;
 if amount>greatest(balance,0) and not coalesce((p_data->>'allow_credit')::boolean,false) then raise exception 'Payment exceeds outstanding debt';end if;
 tid:=public.obligation_journal(p_key,'transfer',amount,card,aid,'Credit card repayment ('||channel||')');
 insert into public.credit_events(user_id,card_id,kind,title,amount_minor,original_minor,event_date,transaction_id,settlement_channel) values(uid,card,'repayment','سداد بطاقة',amount,amount,day,tid,channel) returning id into eid;
 leftover:=amount;
 if profile.opening_due<=coalesce((select min(due_date) from public.credit_due_state where card_id=card and not cancelled and remaining_minor::numeric>0),profile.opening_due) then
  select least(leftover,unallocated_remaining_minor::bigint) into part from public.credit_profile_state where card_id=card;
  if part>0 then insert into public.credit_applications(user_id,event_id,kind,due_month,amount_minor) values(uid,eid,'payment',profile.opening_due,part);leftover:=leftover-part;end if;
 end if;
 for d in select * from public.credit_due_state where user_id=uid and card_id=card and not cancelled and remaining_minor::numeric>0 order by due_date,sequence,id loop
  part:=least(leftover,d.remaining_minor::bigint);
  if part>0 then insert into public.credit_applications(user_id,event_id,due_id,kind,amount_minor) values(uid,eid,d.id,'payment',part);leftover:=leftover-part;end if;exit when leftover=0;
 end loop;
 if leftover>0 then select least(leftover,unallocated_remaining_minor::bigint) into part from public.credit_profile_state where card_id=card;if part>0 then insert into public.credit_applications(user_id,event_id,kind,due_month,amount_minor) values(uid,eid,'payment',profile.opening_due,part);end if;end if;
 return jsonb_build_object('id',eid);
end$$;
revoke all on function public.credit_mutate(uuid,text,jsonb) from public,anon,authenticated;

create function public.planner_receipt(p_key uuid,p_data jsonb,p_previous uuid default null) returns jsonb language plpgsql set search_path='' as $$
declare uid uuid:=auth.uid();old public.salary_payments%rowtype;item jsonb;sid uuid;m date;amount bigint;target bigint;aid uuid;contra uuid;tid uuid;pid uuid;channel text;day date;income boolean;remaining bigint;oid uuid;ps public.payment_schedules%rowtype;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 channel:=coalesce(p_data->>'payment_channel','debit');aid:=public.planner_clearing(channel);
 amount:=(p_data->>'amount_minor')::bigint;day:=coalesce((p_data->>'date')::date,(now() at time zone 'Africa/Cairo')::date);
 if day>(now() at time zone 'Africa/Cairo')::date then raise exception 'CW_FUTURE';end if;
 if p_previous is not null then select * into old from public.salary_payments where user_id=uid and id=p_previous and not voided;if not found or old.card_event_id is not null then raise exception 'PL_RECEIPT';end if;sid:=old.series_id;m:=old.month;
 else sid:=(p_data->>'series_id')::uuid;m:=(p_data->>'month')::date;end if;
 select value into item from jsonb_array_elements(public.salary_occurrences(m)) where value->>'series_id'=sid::text;
 if item is null or item->>'method'<>'cash' then raise exception 'PL_RECEIPT';end if;
 income:=item->>'kind'='income';remaining:=(item->>'remaining_minor')::bigint;
 if amount is null or amount<0 or amount>1000000000000 or not income and amount=0 then raise exception 'CW_AMOUNT';end if;
 if p_previous is null and (remaining<=0 or coalesce((item->>'cancelled')::boolean,false)) then raise exception 'Restore the occurrence before paying';end if;
 if p_previous is not null then
  if old.transaction_id is not null then perform public.reverse_journal(gen_random_uuid(),old.transaction_id);else update public.salary_payments set voided=true where id=old.id;end if;
  target:=case when income then old.target_minor else least(amount,greatest((coalesce(item->>'planned_minor',item->>'amount_minor'))::bigint-greatest((item->>'settled_minor')::bigint-old.target_minor,0),old.target_minor)) end;
 else target:=case when income then remaining else least(amount,remaining) end;end if;
 select sr.legacy_obligation_id into oid from public.salary_rules sr join public.obligations o on o.id=sr.legacy_obligation_id where sr.user_id=uid and sr.series_id=sid and o.kind='association' and o.cancelled_at is null limit 1;
 if oid is not null then select * into ps from public.payment_schedules where user_id=uid and obligation_id=oid and direction=case when income then 'receive' else 'pay' end and date_trunc('month',due_date)::date=m;end if;
 if amount>0 then
  if ps.id is not null then
   contra:=(select ledger_account_id from public.obligations where id=oid and user_id=uid);
   tid:=public.obligation_journal(p_key,'association',amount,case when income then aid else contra end,case when income then contra else aid end,item->>'title');
   insert into public.obligation_payments(user_id,schedule_id,transaction_id,amount_minor,payment_date) values(uid,ps.id,tid,amount,day);
  else
   insert into public.accounts(user_id,name,kind) values(uid,case when income then 'income' else 'expense' end,case when income then 'income' else 'expense' end) on conflict(user_id,kind) where kind in('income','expense','equity') do nothing;
   select id into contra from public.accounts where user_id=uid and kind=case when income then 'income' else 'expense' end;
   -- Income/expense metadata keeps the existing transaction shape; the contra is an internal clearing account.
   insert into public.transactions(user_id,idempotency_key,request,kind,amount_minor,description,source_id,destination_id) values(uid,p_key,p_data,case when income then 'income' else 'expense' end,amount,item->>'title',case when not income then aid end,case when income then aid end) returning id into tid;
   insert into public.ledger_entries(user_id,transaction_id,account_id,amount_minor) values(uid,tid,case when income then aid else contra end,amount),(uid,tid,case when income then contra else aid end,-amount);
  end if;
 end if;
 insert into public.salary_payments(user_id,series_id,month,amount_minor,target_minor,snapshot,transaction_id,payment_channel,payment_date) values(uid,sid,m,amount,target,case when p_previous is null then item else old.snapshot end,tid,channel,day) returning id into pid;
 if p_data ? 'notes' then perform public.save_financial_note('payment',pid,p_data->>'notes');end if;
 return jsonb_build_object('id',pid,'transaction_id',tid);
end$$;
revoke all on function public.planner_receipt(uuid,jsonb,uuid) from public,anon,authenticated;

alter function public.salary_command(uuid,text,jsonb) rename to salary_command_v11;
revoke all on function public.salary_command_v11(uuid,text,jsonb) from public,anon,authenticated;
create function public.salary_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();req jsonb;old public.operation_requests%rowtype;r jsonb;item jsonb;payment public.salary_payments%rowtype;channel text;aid uuid;ps public.payment_schedules%rowtype;contract public.obligations%rowtype;tid uuid;amount bigint;day date;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if not coalesce((p_data->>'planner')::boolean,false) then return public.salary_command_v11(p_key,p_action,p_data);end if;
 if p_key is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid request';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));req:=jsonb_build_array('salary',p_action,p_data);
 select * into old from public.operation_requests where user_id=uid and key=p_key;if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 if p_action='payment_edit' then select * into payment from public.salary_payments where user_id=uid and id=(p_data->>'id')::uuid;end if;
 if p_action='pay' then select value into item from jsonb_array_elements(public.salary_occurrences((p_data->>'month')::date)) where value->>'series_id'=p_data->>'series_id';end if;
 if p_action='pay' and item->>'method'='cash' or p_action='payment_edit' and p_data->>'source'='salary' and payment.card_event_id is null then
  r:=public.planner_receipt(gen_random_uuid(),p_data,case when p_action='payment_edit' then payment.id end);
 elsif p_action='payment_edit' and p_data->>'source'='legacy' then
  select op.schedule_id into aid from public.obligation_payments op where op.user_id=uid and op.transaction_id=(p_data->>'transaction_id')::uuid and not exists(select 1 from public.journal_reversals j where j.original_id=op.transaction_id);
  if aid is null then raise exception 'PL_RECEIPT';end if;
  perform public.reverse_journal(gen_random_uuid(),(p_data->>'transaction_id')::uuid);
  r:=public.salary_command(gen_random_uuid(),'legacy_pay',p_data||jsonb_build_object('schedule_id',aid));
 elsif p_action='legacy_pay' then
  channel:=coalesce(p_data->>'payment_channel','debit');aid:=public.planner_clearing(channel);amount:=(p_data->>'amount_minor')::bigint;day:=coalesce((p_data->>'date')::date,(now() at time zone 'Africa/Cairo')::date);
  if day>(now() at time zone 'Africa/Cairo')::date then raise exception 'CW_FUTURE';end if;
  select * into ps from public.payment_schedules where user_id=uid and id=(p_data->>'schedule_id')::uuid;select * into contract from public.obligations where user_id=uid and id=ps.obligation_id;
  if ps.id is null or amount is null or amount<=0 or amount>(select remaining_minor::numeric from public.schedule_balances where id=ps.id and user_id=uid) then raise exception 'PL_RECEIPT';end if;
  if exists(select 1 from public.credit_events where user_id=uid and legacy_obligation_id=contract.id and not cancelled) then raise exception 'Manage this installment through its card';end if;
  tid:=public.obligation_journal(gen_random_uuid(),case when contract.kind='association' then 'association' else 'principal' end,amount,case when ps.direction='pay' then contract.ledger_account_id else aid end,case when ps.direction='pay' then aid else contract.ledger_account_id end,contract.title);
  insert into public.obligation_payments(user_id,schedule_id,transaction_id,amount_minor,payment_date) values(uid,ps.id,tid,amount,day);
  if p_data ? 'notes' then perform public.save_financial_note('transaction',tid,p_data->>'notes');end if;r:=jsonb_build_object('transaction_id',tid);
 else return public.salary_command_v11(p_key,p_action,p_data);end if;
 perform public.assert_financial_integrity(uid);
 insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,req,r);return r;
end$$;
revoke all on function public.salary_command(uuid,text,jsonb) from public,anon;
grant execute on function public.salary_command(uuid,text,jsonb) to authenticated;

create function public.credit_workflow_command_v12_internal(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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
  if p_action='repay' and not exists(select 1 from public.accounts where user_id=uid and id=(p_data->>'account_id')::uuid and archived_at is null and kind in('cash','bank','settlement_clearing')) then raise exception 'CW_ACCOUNT';end if;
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
  values(uid,card,st_start,st_end,st_due,st_amount::text,array(select t.id from public.transactions t join public.accounts a on a.id=t.source_id left join public.credit_events ce on ce.transaction_id=t.id and ce.user_id=uid and ce.kind='repayment' where t.user_id=uid and t.destination_id=card and t.kind='transfer' and a.kind in('cash','bank','settlement_clearing') and coalesce(ce.event_date,(t.created_at at time zone 'Africa/Cairo')::date)<=st_end),true,minimum) returning id into target;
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
revoke all on function public.credit_workflow_command_v12_internal(uuid,text,jsonb) from public,anon,authenticated;

-- Existing callers keep their account-selected behavior. New planner callers select only a method.
alter function public.credit_workflow_command(uuid,text,jsonb) rename to credit_workflow_command_v11;
revoke all on function public.credit_workflow_command_v11(uuid,text,jsonb) from public,anon,authenticated;
create function public.credit_workflow_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare aid uuid;channel text;original uuid;oldchannel text;begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if coalesce((p_data->>'planner')::boolean,false) and (p_action='repay' or p_action='edit' and exists(select 1 from public.credit_events where user_id=auth.uid() and id=(p_data->>'event_id')::uuid and kind='repayment')) then
  channel:=coalesce(p_data->>'payment_channel','debit');
  if channel not in('cash','debit') then raise exception 'PL_CHANNEL';end if;
  select t.source_id,coalesce(e.settlement_channel,case when a.kind='cash' then 'cash' else 'debit' end) into original,oldchannel from public.credit_events e join public.transactions t on t.id=e.transaction_id join public.accounts a on a.id=t.source_id where e.user_id=auth.uid() and e.id=(p_data->>'event_id')::uuid and e.kind='repayment';
  aid:=case when original is not null and channel=oldchannel then original else public.planner_clearing(channel) end;
  p_data:=p_data||jsonb_build_object('account_id',aid);
 end if;
 return public.credit_workflow_command_v12_internal(p_key,p_action,p_data);
end$$;
revoke all on function public.credit_workflow_command(uuid,text,jsonb) from public,anon;
grant execute on function public.credit_workflow_command(uuid,text,jsonb) to authenticated;

create or replace view public.statement_balances with(security_invoker=true) as
select s.id,s.user_id,s.account_id,s.start_date,s.end_date,s.due_date,s.closing_minor,s.included_payment_ids,s.created_at,
 case when coalesce(s.bank_reported,false) then
 greatest(s.closing_minor::numeric-coalesce((select sum(le.amount_minor) from public.ledger_entries le join public.transactions t on t.id=le.transaction_id join public.accounts a on a.id=t.source_id left join public.credit_events ce on ce.transaction_id=t.id and ce.user_id=s.user_id and ce.kind='repayment' where le.user_id=s.user_id and le.account_id=s.account_id and le.amount_minor>0 and t.user_id=s.user_id and t.kind='transfer' and a.kind in('cash','bank','settlement_clearing') and coalesce(ce.event_date,(t.created_at at time zone 'Africa/Cairo')::date)>=s.end_date and t.id<>all(s.included_payment_ids) and not coalesce(ce.cancelled,false) and not exists(select 1 from public.journal_reversals j where j.user_id=s.user_id and j.original_id=t.id)),0),0)::text
 else greatest(s.closing_minor::numeric-coalesce((select sum(e.amount_minor) from public.ledger_entries e join public.transactions t on t.id=e.transaction_id where e.account_id=s.account_id and e.amount_minor>0 and t.kind='transfer' and (t.created_at at time zone 'Africa/Cairo')::date>=s.end_date and t.id<>all(s.included_payment_ids) and not exists(select 1 from public.journal_reversals j where j.original_id=t.id)),0),0)::text end remaining_minor
from public.card_statements s;

alter function public.salary_snapshot(date,jsonb) rename to salary_snapshot_v11;
revoke all on function public.salary_snapshot_v11(date,jsonb) from public,anon,authenticated;
create function public.salary_snapshot(p_month date,p_scenario jsonb default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;payments jsonb;begin
 r:=public.salary_snapshot_v11(p_month,p_scenario);
 -- Repayments are actual settlements in their payment month, once per event, not once per due allocation.
 select coalesce(jsonb_agg(value),'[]') into payments from jsonb_array_elements(r->'payments') where value->>'source'<>'credit';
 select payments||coalesce(jsonb_agg(jsonb_build_object('id',e.id,'source','credit','title',e.title,'amount_minor',e.amount_minor::text,'transaction_id',e.transaction_id,'card_event_id',e.id,'payment_channel',coalesce(e.settlement_channel,case when a.kind='cash' then 'cash' else 'debit' end),'payment_date',e.event_date,'reversed',e.cancelled) order by e.event_date,e.id),'[]') into payments from public.credit_events e join public.transactions t on t.id=e.transaction_id left join public.accounts a on a.id=t.source_id where e.user_id=auth.uid() and e.kind='repayment' and date_trunc('month',e.event_date)::date=date_trunc('month',p_month)::date;
 select coalesce(jsonb_agg(value||jsonb_build_object('payment_date',case when value->>'source'='salary' then (select coalesce(sp.payment_date,(sp.created_at at time zone 'Africa/Cairo')::date) from public.salary_payments sp where sp.id=(value->>'id')::uuid and sp.user_id=auth.uid()) when value->>'source'='legacy' then (select coalesce(op.payment_date,(op.created_at at time zone 'Africa/Cairo')::date) from public.obligation_payments op where op.transaction_id=(value->>'transaction_id')::uuid and op.user_id=auth.uid()) else (value->>'payment_date')::date end)),'[]') into payments from jsonb_array_elements(payments);
 return r||jsonb_build_object('planner_version',12,'payments',payments);
end$$;
revoke all on function public.salary_snapshot(date,jsonb) from public,anon;
grant execute on function public.salary_snapshot(date,jsonb) to authenticated;
alter function public.export_finance() rename to export_finance_v11;
revoke all on function public.export_finance_v11() from public,anon,authenticated;
create function public.export_finance() returns jsonb language plpgsql stable security definer set search_path='' as $$begin return jsonb_set(public.export_finance_v11(),'{schema_version}','12');end$$;
revoke all on function public.export_finance() from public,anon;
grant execute on function public.export_finance() to authenticated;
alter function public.data_command(uuid,text,jsonb) rename to data_command_v11;
revoke all on function public.data_command_v11(uuid,text,jsonb) from public,anon,authenticated;
create function public.data_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$declare payload jsonb;converted text;begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_action='restore' then
  if p_data->>'payload_text' is null or octet_length(p_data->>'payload_text')>20000000 or encode(sha256(convert_to(p_data->>'payload_text','UTF8')),'hex') is distinct from p_data->>'sha256' then raise exception 'Invalid backup checksum or size';end if;
  payload:=(p_data->>'payload_text')::jsonb;
  if payload->>'schema_version'='12' then converted:=jsonb_set(payload,'{schema_version}','11')::text;p_data:=jsonb_build_object('payload_text',converted,'sha256',encode(sha256(convert_to(converted,'UTF8')),'hex'));end if;
 end if;
 return public.data_command_v11(p_key,p_action,p_data);
end$$;
revoke all on function public.data_command(uuid,text,jsonb) from public,anon;
grant execute on function public.data_command(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
