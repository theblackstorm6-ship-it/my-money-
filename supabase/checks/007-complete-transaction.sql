-- COMPLETE migration 007 for the EXISTING My Money project after successful 006.
-- Run the entire file once. No UUIDs, passwords or financial amounts need editing.
BEGIN;
DO $preflight$
begin
 if to_regprocedure('public.salary_snapshot(date,jsonb)') is null or to_regclass('public.credit_dues') is null then raise exception 'Migration 006 must be completed first';end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='accounts' and column_name='archived_at') or to_regprocedure('public.salary_command_v6(uuid,text,jsonb)') is not null then raise exception '007 objects already exist. Do not rerun; inspect record-management-readiness.sql first';end if;
 if (select count(*) from public.authorized_users)<>1 then raise exception 'Expected exactly one existing authorized owner';end if;
end $preflight$;
CREATE TEMP TABLE my_money_007_auth_guard ON COMMIT DROP AS
select (select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u) users_hash,
       (select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.user_id)::text,'[]')) from public.authorized_users o) owners_hash;
-- BEGIN ORIGINAL MIGRATION 007 (unchanged).
-- Additive UX/account-management upgrade. No Auth/user reset or default financial data.
-- Prerequisite: migration 006. Nullable additions preserve schema-5/6 backup compatibility.
alter table public.accounts add column archived_at timestamptz;
alter table public.salary_preferences add column cards_hidden boolean;
alter table public.salary_wishlist add column deleted_at timestamptz;
alter table public.obligations add column cancelled_at timestamptz;
create or replace view public.obligation_balances with(security_invoker=true) as
 select o.id,o.user_id,o.title,o.kind,o.ledger_account_id,o.amount_minor,o.periods,o.start_date,o.payout_period,o.created_at,coalesce(sum(e.amount_minor),0)::text balance_minor,
 (case when o.kind in('debt','installment') then greatest(-coalesce(sum(e.amount_minor),0),0) else greatest(coalesce(sum(e.amount_minor),0),0) end)::text outstanding_minor,o.cancelled_at
 from public.obligations o left join public.ledger_entries e on e.account_id=o.ledger_account_id group by o.id;
create or replace view public.schedule_balances with(security_invoker=true) as
 select s.*,o.title,o.kind,coalesce(sum(p.amount_minor) filter(where r.original_id is null),0)::text paid_minor,
 (s.amount_minor-coalesce(sum(p.amount_minor) filter(where r.original_id is null),0))::text remaining_minor
 from public.payment_schedules s join public.obligations o on o.id=s.obligation_id left join public.obligation_payments p on p.schedule_id=s.id left join public.journal_reversals r on r.original_id=p.transaction_id where o.cancelled_at is null group by s.id,o.title,o.kind;
alter function public.obligation_command(uuid,text,jsonb) rename to obligation_command_v6;
revoke all on function public.obligation_command_v6(uuid,text,jsonb) from public,anon,authenticated;
create function public.obligation_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 if not exists(select 1 from public.operation_requests where user_id=auth.uid() and key=p_key) and p_action='settle' and exists(select 1 from public.payment_schedules s join public.obligations o on o.id=s.obligation_id where s.id=(p_data->>'schedule_id')::uuid and o.user_id=auth.uid() and o.cancelled_at is not null) then raise exception 'Contract was cancelled';end if;
 return public.obligation_command_v6(p_key,p_action,p_data);
end$$;
revoke all on function public.obligation_command(uuid,text,jsonb) from public,anon;
grant execute on function public.obligation_command(uuid,text,jsonb) to authenticated;

alter function public.salary_command(uuid,text,jsonb) rename to salary_command_v6;
revoke all on function public.salary_command_v6(uuid,text,jsonb) from public,anon,authenticated;
create function public.salary_command(p_key uuid,p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();old public.operation_requests%rowtype;req jsonb;result jsonb;m date;sid uuid;w public.salary_wishlist%rowtype;p public.salary_payments%rowtype;ce public.credit_events%rowtype;r record;card uuid;tid uuid;amount bigint;cash uuid;o public.obligations%rowtype;t public.transactions%rowtype;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_key is null or p_data is null then raise exception 'Invalid request';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 req:=jsonb_build_array('salary',p_action,p_data);
 select * into old from public.operation_requests where user_id=uid and key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 if p_action in('item_delete','item_cancel') then
  m:=(p_data->>'month')::date;sid:=(p_data->>'series_id')::uuid;
  if m is null or extract(day from m)<>1 or not exists(select 1 from public.salary_rules where user_id=uid and series_id=sid and not archived and effective_from<=m and (effective_to is null or effective_to>=m)) then raise exception 'Budget item unavailable';end if;
  -- Never discard confirmed history. A historical month can still be viewed/reversed.
  if exists(select 1 from public.salary_payments sp left join public.journal_reversals j on j.original_id=sp.transaction_id left join public.credit_events c on c.id=sp.card_event_id where sp.user_id=uid and sp.series_id=sid and sp.month>=m and not sp.voided and j.original_id is null and not coalesce(c.cancelled,false))
   or exists(select 1 from public.salary_rules sr join public.plan_events e on e.item_id=sr.legacy_plan_id left join public.journal_reversals j on j.original_id=e.transaction_id where sr.user_id=uid and sr.series_id=sid and sr.effective_from>=m and e.action in('spend','receive') and j.original_id is null)
  then raise exception 'Reverse confirmed payments before deleting this period';end if;
  if p_action='item_delete' then
   result:=public.salary_command_v6(gen_random_uuid(),'item_skip',p_data);
  else
   update public.salary_rules set archived=true where user_id=uid and series_id=sid and effective_from>=m;
   update public.salary_rules set effective_to=(m-interval '1 month')::date where user_id=uid and series_id=sid and not archived and effective_from<m and (effective_to is null or effective_to>=m);
   -- Prevent an old-client rollover from rematerializing the cancelled recurring item.
   update public.plan_items set closed=true where user_id=uid and id in(select legacy_plan_id from public.salary_rules where user_id=uid and series_id=sid) and month>=m;
   result:=jsonb_build_object('cancelled_from',m);
  end if;
 elsif p_action in('legacy_contract_cancel','legacy_contract_edit') then
  select * into o from public.obligations where id=(p_data->>'id')::uuid and user_id=uid and cancelled_at is null;
  if not found then raise exception 'Contract unavailable';end if;
  if exists(select 1 from public.credit_events where legacy_obligation_id=o.id and not cancelled) then raise exception 'Reverse the card mapping before changing its original contract';end if;
  if exists(select 1 from public.obligation_payments op join public.payment_schedules ps on ps.id=op.schedule_id left join public.journal_reversals j on j.original_id=op.transaction_id where ps.obligation_id=o.id and op.user_id=uid and j.original_id is null) then raise exception 'Reverse confirmed payments before editing this contract';end if;
  select tx.* into t from public.transactions tx join public.ledger_entries e on e.transaction_id=tx.id where e.account_id=o.ledger_account_id and tx.user_id=uid and tx.kind in('obligation_opening','purchase_credit','principal') and not exists(select 1 from public.journal_reversals j where j.original_id=tx.id) order by tx.created_at limit 1;
  if found then perform public.reverse_journal(gen_random_uuid(),t.id);end if;
  update public.obligations set cancelled_at=now() where id=o.id and user_id=uid;
  if p_action='legacy_contract_edit' then
   select a.id into cash from public.accounts a where a.user_id=uid and a.kind in('cash','bank') and a.id in(t.source_id,t.destination_id);
   result:=public.obligation_command(gen_random_uuid(),'create',p_data||jsonb_build_object('kind',o.kind,'existing',coalesce(t.kind='obligation_opening',false),'account_id',cash));
  else result:=jsonb_build_object('cancelled',true);end if;
 elsif p_action in('journal_cancel','journal_edit') then
  select * into t from public.transactions where id=(p_data->>'id')::uuid and user_id=uid and kind in('income','expense','transfer');
  if not found then raise exception 'Journal unavailable';end if;
  if exists(select 1 from public.salary_payments where user_id=uid and transaction_id=t.id) or exists(select 1 from public.plan_events where user_id=uid and transaction_id=t.id) or exists(select 1 from public.obligation_payments where user_id=uid and transaction_id=t.id) or exists(select 1 from public.credit_events where user_id=uid and (transaction_id=t.id or fee_transaction_id=t.id)) then raise exception 'Edit this linked payment through its source record';end if;
  if exists(select 1 from public.accounts where id in(t.source_id,t.destination_id) and user_id=uid and kind='credit_card') then raise exception 'Review this legacy card journal from its card account first';end if;
  perform public.reverse_journal(gen_random_uuid(),t.id);
  if p_action='journal_edit' then
   tid:=public.post_transaction(gen_random_uuid(),t.kind,(p_data->>'amount_minor')::bigint,case when t.kind='income' then null else (p_data->>'account_id')::uuid end,case when t.kind='expense' then null when t.kind='income' then (p_data->>'account_id')::uuid else (p_data->>'destination_id')::uuid end,coalesce(p_data->>'description',t.description));
   result:=jsonb_build_object('transaction_id',tid);
  else result:=jsonb_build_object('reversed',true);end if;
 elsif p_action='wish_delete' then
  select * into w from public.salary_wishlist where id=(p_data->>'id')::uuid and user_id=uid and deleted_at is null;
  if not found then raise exception 'Wishlist item unavailable';end if;
  if w.approved_series_id is not null then perform public.salary_command_v6(gen_random_uuid(),'wish_unapprove',jsonb_build_object('id',w.id));end if;
  update public.salary_wishlist set deleted_at=now() where id=w.id and user_id=uid;
  result:=jsonb_build_object('deleted',true);
 elsif p_action='cards_visibility' then
  if jsonb_typeof(p_data->'hidden') is distinct from 'boolean' then raise exception 'Invalid preference';end if;
  insert into public.salary_preferences(user_id,cards_hidden) values(uid,(p_data->>'hidden')::boolean) on conflict(user_id) do update set cards_hidden=excluded.cards_hidden;
  result:=jsonb_build_object('saved',true);
 elsif p_action in('card_archive','card_restore') then
  card:=(p_data->>'card_id')::uuid;
  if not exists(select 1 from public.accounts where id=card and user_id=uid and kind='credit_card') then raise exception 'Card unavailable';end if;
  if p_action='card_archive' then
   -- The ledger includes all installment principal. At zero balance, remaining
   -- raw dues are covered by unapplied issuer credits; do not trap a settled card.
   if exists(select 1 from public.account_balances where id=card and balance_minor::numeric<>0)
   then raise exception 'Settle card balance and all outstanding installments before closing';end if;
   if exists(
    with months(planned_month) as(select distinct greatest(effective_from,date_trunc('month',now() at time zone 'Africa/Cairo')::date) m from public.salary_rules where user_id=uid and card_id=card and not archived and (effective_to is null or effective_to>=date_trunc('month',now() at time zone 'Africa/Cairo')::date)
     union select distinct (greatest(effective_from,date_trunc('month',now() at time zone 'Africa/Cairo')::date)+interval '1 month')::date from public.salary_rules where user_id=uid and card_id=card and recurring and not archived and (effective_to is null or effective_to>=date_trunc('month',now() at time zone 'Africa/Cairo')::date))
    select 1 from months cross join lateral jsonb_array_elements(public.salary_occurrences(months.planned_month)) i where i->>'card_id'=card::text and (i->>'remaining_minor')::numeric>0 and not (i->>'closed')::boolean
   )
    or exists(select 1 from public.salary_wishlist where user_id=uid and card_id=card and deleted_at is null and approved_series_id is null)
   then raise exception 'Cancel or change future card plans and wishlist items before closing';end if;
   update public.accounts set archived_at=now() where id=card and user_id=uid;
  else update public.accounts set archived_at=null where id=card and user_id=uid;end if;
  result:=jsonb_build_object('archived',p_action='card_archive');
 elsif p_action='credit_event_replace' then
  select * into ce from public.credit_events where id=(p_data->>'event_id')::uuid and user_id=uid and not cancelled;
  if not found or ce.kind not in('cash_advance','repayment','refund') then raise exception 'Operation unavailable for replacement';end if;
  if exists(select 1 from public.accounts where id=ce.card_id and user_id=uid and archived_at is not null) then raise exception 'Restore the archived card before using it';end if;
  perform public.salary_command_v6(gen_random_uuid(),'credit_cancel',jsonb_build_object('event_id',ce.id));
  result:=public.salary_command_v6(gen_random_uuid(),case ce.kind when 'cash_advance' then 'credit_advance' when 'repayment' then 'credit_repay' else 'credit_refund' end,p_data||jsonb_build_object('card_id',ce.card_id,'event_id',ce.reference_id));
 elsif p_action='payment_edit' then
  amount:=(p_data->>'amount_minor')::bigint;cash:=(p_data->>'account_id')::uuid;
  if p_data->>'source'='salary' then
   select * into p from public.salary_payments where id=(p_data->>'id')::uuid and user_id=uid and not voided;
   if not found then raise exception 'Payment unavailable';end if;
   if p.card_event_id is not null then raise exception 'Correct card purchase through its transaction, or reverse its link first';end if;
   perform public.salary_command_v6(gen_random_uuid(),'reverse_payment',jsonb_build_object('id',p.id));
   result:=public.salary_command_v6(gen_random_uuid(),'pay',jsonb_build_object('series_id',p.series_id,'month',p.month,'amount_minor',amount,'account_id',cash));
  elsif p_data->>'source'='credit' then
   select * into ce from public.credit_events where id=(p_data->>'id')::uuid and user_id=uid and kind='repayment' and not cancelled;
   if not found then raise exception 'Payment unavailable';end if;
   if exists(select 1 from public.accounts where id=ce.card_id and user_id=uid and archived_at is not null) then raise exception 'Restore the archived card before using it';end if;
   perform public.salary_command_v6(gen_random_uuid(),'credit_cancel',jsonb_build_object('event_id',ce.id));
   result:=public.salary_command_v6(gen_random_uuid(),'credit_repay',jsonb_build_object('card_id',ce.card_id,'amount_minor',amount,'account_id',cash,'date',ce.event_date));
  elsif p_data->>'source'='legacy' then
   tid:=(p_data->>'transaction_id')::uuid;
   if exists(select 1 from public.obligation_payments op join public.payment_schedules s on s.id=op.schedule_id join public.credit_events c on c.legacy_obligation_id=s.obligation_id where op.transaction_id=tid and op.user_id=uid and not c.cancelled) then raise exception 'Reverse the card mapping before changing its original payment';end if;
   perform public.salary_command_v6(gen_random_uuid(),'reverse_legacy',jsonb_build_object('transaction_id',tid));
   select * into r from public.plan_events where transaction_id=tid and user_id=uid;
   if found then result:=public.plan_command(gen_random_uuid(),r.action,jsonb_build_object('id',r.item_id,'amount_minor',amount,'account_id',cash));
   else
    select * into r from public.obligation_payments where transaction_id=tid and user_id=uid;
    if not found then raise exception 'Payment unavailable';end if;
    result:=public.obligation_command(gen_random_uuid(),'settle',jsonb_build_object('schedule_id',r.schedule_id,'amount_minor',amount,'account_id',cash));
   end if;
  else raise exception 'Invalid payment source';end if;
 else
  if p_action='reverse_legacy' and exists(select 1 from public.obligation_payments op join public.payment_schedules s on s.id=op.schedule_id join public.credit_events c on c.legacy_obligation_id=s.obligation_id where op.transaction_id=(p_data->>'transaction_id')::uuid and op.user_id=uid and not c.cancelled) then raise exception 'Reverse the card mapping before changing its original payment';end if;
  if p_action in('wish_edit','wish_approve','wish_unapprove') and not exists(select 1 from public.salary_wishlist where id=(p_data->>'id')::uuid and user_id=uid and deleted_at is null) then raise exception 'Wishlist item unavailable';end if;
  card:=nullif(p_data->>'card_id','')::uuid;
  if p_action='item_edit' and card is null and coalesce(p_data->>'method','')<>'cash' then
   select coalesce(card,sr.card_id) into card from public.salary_rules sr where sr.user_id=uid and sr.series_id=(p_data->>'series_id')::uuid and not sr.archived and sr.effective_from<=(p_data->>'month')::date and (sr.effective_to is null or sr.effective_to>=(p_data->>'month')::date) order by sr.effective_from desc limit 1;
  elsif p_action in('wish_edit','wish_approve') and card is null and coalesce(p_data->>'method','')<>'cash' then
   select coalesce(card,sw.card_id) into card from public.salary_wishlist sw where sw.user_id=uid and sw.id=(p_data->>'id')::uuid and sw.method<>'cash';
  elsif p_action like 'credit_%' and card is null then
   select c.card_id into card from public.credit_events c where c.user_id=uid and c.id=(p_data->>'event_id')::uuid;
  elsif p_action='reverse_payment' then
   select c.card_id into card from public.salary_payments sp join public.credit_events c on c.id=sp.card_event_id where sp.user_id=uid and sp.id=(p_data->>'id')::uuid;
  end if;
  if card is not null and exists(select 1 from public.accounts where id=card and user_id=uid and archived_at is not null) then raise exception 'Restore the archived card before using it';end if;
  if p_action in('item_create','item_edit','wish_create','wish_edit','wish_approve') and card is not null and not exists(select 1 from public.credit_profiles cp join public.accounts a on a.id=cp.card_id where cp.card_id=card and cp.user_id=uid and a.archived_at is null) then raise exception 'Configured active card required';end if;
  if p_action='pay' and exists(select 1 from jsonb_array_elements(public.salary_occurrences((p_data->>'month')::date)) i join public.accounts a on a.id=nullif(i->>'card_id','')::uuid where i->>'series_id'=p_data->>'series_id' and a.archived_at is not null) then raise exception 'Restore the archived card before using it';end if;
  if p_action='credit_correct' and p_data->>'title' is not null then
   if length(trim(p_data->>'title')) not between 1 and 120 then raise exception 'Invalid title';end if;
   result:=public.salary_command_v6(gen_random_uuid(),p_action,p_data);
   update public.credit_events set title=trim(p_data->>'title') where id=(p_data->>'event_id')::uuid and user_id=uid;
  else return public.salary_command_v6(p_key,p_action,p_data);end if;
 end if;
 insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,req,result);return result;
end$$;
revoke all on function public.salary_command(uuid,text,jsonb) from public,anon;
grant execute on function public.salary_command(uuid,text,jsonb) to authenticated;

alter function public.salary_snapshot(date,jsonb) rename to salary_snapshot_v6;
revoke all on function public.salary_snapshot_v6(date,jsonb) from public,anon,authenticated;
create function public.salary_snapshot(p_month date,p_scenario jsonb default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();s jsonb;i jsonb;parts jsonb:='[]';base numeric:=0;adjustments numeric:=0;bonuses numeric:=0;additional numeric:=0;collections numeric:=0;expected numeric:=0;v numeric;b numeric;history jsonb;legacy_cards jsonb;hidden boolean;payments jsonb;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_scenario is not null and not exists(select 1 from public.salary_wishlist w where w.id=(p_scenario->>'wishlist_id')::uuid and w.user_id=uid and w.deleted_at is null) then raise exception 'Wishlist item unavailable';end if;
 s:=public.salary_snapshot_v6(p_month,p_scenario);
 for i in select value from jsonb_array_elements(s->'items') where value->>'kind'='income' loop
  v:=(i->>'amount_minor')::numeric;expected:=expected+v;
  if i->>'income_type'='salary' then
   b:=coalesce(nullif((i->>'base_minor')::numeric,0),v);base:=base+b;adjustments:=adjustments+v-b;
  elsif i->>'income_type' in('bonus','incentive') then bonuses:=bonuses+v;
  else additional:=additional+v;end if;
  parts:=parts||jsonb_build_array(jsonb_build_object('series_id',i->>'series_id','title',i->>'title','type',i->>'income_type','expected_minor',v::text,'confirmed_minor',i->>'paid_minor','effective_minor',i->>'effective_income_minor','month',p_month,'source',case when i->>'legacy_plan_id' is not null then 'legacy_plan' else 'salary_rule' end,'recurring',i->'recurring'));
 end loop;
 for i in select to_jsonb(sc) from public.schedule_balances sc where sc.user_id=uid and sc.direction='receive' and date_trunc('month',sc.due_date)::date=p_month and not exists(select 1 from public.credit_events c where c.legacy_obligation_id=sc.obligation_id and not c.cancelled) loop
  v:=(i->>'amount_minor')::numeric;collections:=collections+v;expected:=expected+v;
  parts:=parts||jsonb_build_array(jsonb_build_object('title',i->>'title','type','collection','expected_minor',v::text,'confirmed_minor',i->>'paid_minor','effective_minor',v::text,'month',p_month,'source','legacy_receivable','schedule_id',i->>'id'));
 end loop;
 if expected<>(s->>'estimated_income_minor')::numeric then raise exception 'Income breakdown does not reconcile';end if;
 select coalesce(jsonb_agg(x order by x->>'effective_from',x->>'created_at'),'[]') into history from (
  select to_jsonb(r)||jsonb_build_object('history_type','rule') x from public.salary_rules r where r.user_id=uid and r.kind='income'
  union all select to_jsonb(o)||jsonb_build_object('history_type','override','title',r.title,'effective_from',o.month) from public.salary_overrides o join lateral(select sr.title from public.salary_rules sr where sr.user_id=uid and sr.series_id=o.series_id and sr.kind='income' order by sr.effective_from desc limit 1)r on true where o.user_id=uid
  union all select jsonb_build_object('id',op.key,'series_id',op.request->2->>'series_id','title',r.title,'effective_from',op.request->2->>'month','amount_minor',op.request->2->'amount_minor','created_at',op.created_at,'history_type','change_event','action',op.request->>1,'scope',op.request->2->>'scope')
  from public.operation_requests op join lateral(select sr.title from public.salary_rules sr where sr.user_id=uid and sr.series_id=nullif(op.request->2->>'series_id','')::uuid and sr.kind='income' order by sr.effective_from desc limit 1) r on true where op.user_id=uid and op.request->>0='salary' and op.request->>1 in('item_edit','item_delete','item_cancel')
 ) h;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'balance_minor',a.balance_minor,'created_at',a.created_at,'archived',ac.archived_at is not null,'configured',cp.card_id is not null,'opening_minor',coalesce((select sum(t.amount_minor) from public.transactions t where t.user_id=uid and t.destination_id=a.id and t.kind='opening'),0)::text)),'[]') into legacy_cards from public.account_balances a join public.accounts ac on ac.id=a.id left join public.credit_profiles cp on cp.card_id=a.id where a.user_id=uid and a.kind='credit_card';
 select coalesce(jsonb_agg(value||jsonb_build_object('account_id',(select case when tx.kind='income' then tx.destination_id else tx.source_id end from public.transactions tx where tx.id=nullif(value->>'transaction_id','')::uuid and tx.user_id=uid),'income',case when value->>'source'='salary' then value->'snapshot'->>'kind'='income' else exists(select 1 from public.plan_events pe join public.plan_items pi on pi.id=pe.item_id where pe.transaction_id=nullif(value->>'transaction_id','')::uuid and pe.user_id=uid and pi.kind='income') or exists(select 1 from public.obligation_payments op join public.payment_schedules ps on ps.id=op.schedule_id where op.transaction_id=nullif(value->>'transaction_id','')::uuid and op.user_id=uid and ps.direction='receive') end)),'[]') into payments from jsonb_array_elements(s->'payments');
 select coalesce(cards_hidden,false) into hidden from public.salary_preferences where user_id=uid;
 return s||jsonb_build_object('ux_version',7,'reversed_journal_ids',coalesce((select jsonb_agg(j.original_id) from public.journal_reversals j where j.user_id=uid),'[]'),'linked_journal_ids',coalesce((select jsonb_agg(tid) from (select transaction_id tid from public.salary_payments where user_id=uid union select transaction_id from public.plan_events where user_id=uid union select transaction_id from public.obligation_payments where user_id=uid union select transaction_id from public.credit_events where user_id=uid union select fee_transaction_id from public.credit_events where user_id=uid) l where tid is not null),'[]'),'payments',payments,'cards_hidden',coalesce(hidden,false),'profiles',coalesce((select jsonb_agg(to_jsonb(cp)) from public.credit_profile_state cp join public.accounts a on a.id=cp.card_id where cp.user_id=uid and a.archived_at is null),'[]'),'archived_card_ids',coalesce((select jsonb_agg(a.id) from public.accounts a where a.user_id=uid and a.kind='credit_card' and a.archived_at is not null),'[]'),'credit_account_review',legacy_cards,'legacy_contracts',coalesce((select jsonb_agg(to_jsonb(o)) from public.obligations o where o.user_id=uid and o.cancelled_at is null),'[]'),'income_history',history,'income_breakdown',jsonb_build_object('base_minor',base::text,'adjustments_minor',adjustments::text,'bonuses_minor',bonuses::text,'additional_minor',additional::text,'collections_minor',collections::text,'total_minor',expected::text,'effective_total_minor',s->>'effective_income_minor','components',parts));
end$$;
revoke all on function public.salary_snapshot(date,jsonb) from public,anon;
grant execute on function public.salary_snapshot(date,jsonb) to authenticated;
notify pgrst,'reload schema';

-- Version 7 preserves archived/deleted state; an older server must not silently drop it.
alter function public.export_finance() rename to export_finance_v6;
revoke all on function public.export_finance_v6() from public,anon,authenticated;
create function public.export_finance() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin return jsonb_set(public.export_finance_v6(),'{schema_version}','7');end$$;
revoke all on function public.export_finance() from public,anon;
grant execute on function public.export_finance() to authenticated;
alter function public.data_command(uuid,text,jsonb) rename to data_command_v6;
revoke all on function public.data_command_v6(uuid,text,jsonb) from public,anon,authenticated;
create function public.data_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare payload jsonb;converted text;
begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_action='restore' then
  if p_data->>'payload_text' is null or octet_length(p_data->>'payload_text')>20000000 or encode(sha256(convert_to(p_data->>'payload_text','UTF8')),'hex') is distinct from p_data->>'sha256' then raise exception 'Invalid backup checksum or size';end if;
  payload:=(p_data->>'payload_text')::jsonb;
  if payload->>'schema_version'='7' then
   converted:=jsonb_set(payload,'{schema_version}','6')::text;
   return public.data_command_v6(p_key,p_action,jsonb_build_object('payload_text',converted,'sha256',encode(sha256(convert_to(converted,'UTF8')),'hex')));
  end if;
 end if;
 return public.data_command_v6(p_key,p_action,p_data);
end$$;
revoke all on function public.data_command(uuid,text,jsonb) from public,anon;
grant execute on function public.data_command(uuid,text,jsonb) to authenticated;

-- END ORIGINAL MIGRATION 007.
DO $verification$
declare item record;
begin
 for item in select * from (-- Read-only administrator checks AFTER 007. No private rows returned.
select 'ux_columns_present' check_name,(select count(*)=4 from information_schema.columns where table_schema='public' and (table_name,column_name) in(('accounts','archived_at'),('salary_preferences','cards_hidden'),('salary_wishlist','deleted_at'),('obligations','cancelled_at'))) passed
union all select 'internal_v6_helpers_private',not has_function_privilege('authenticated','public.salary_command_v6(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_command_v6(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.salary_snapshot_v6(date,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_snapshot_v6(date,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.obligation_command_v6(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.data_command_v6(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.export_finance_v6()','EXECUTE')
union all select 'owner_apis_authorized',has_function_privilege('authenticated','public.salary_command(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_command(uuid,text,jsonb)','EXECUTE') and has_function_privilege('authenticated','public.salary_snapshot(date,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_snapshot(date,jsonb)','EXECUTE') and position('income_breakdown' in pg_get_functiondef('public.salary_snapshot(date,jsonb)'::regprocedure))>0 and position('''7''' in pg_get_functiondef('public.export_finance()'::regprocedure))>0
union all select 'cancelled_contracts_excluded',position('cancelled_at' in pg_get_viewdef('public.schedule_balances'::regclass,true))>0
union all select 'journals_balance',not exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0)
order by check_name) checks loop
  if item.passed is distinct from true then raise exception 'Readiness failed: %. Transaction rolled back.',item.check_name;end if;
 end loop;
 if not exists(select 1 from pg_temp.my_money_007_auth_guard g where
  g.users_hash=(select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u)
  and g.owners_hash=(select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.user_id)::text,'[]')) from public.authorized_users o)
 ) then raise exception 'Authentication or owner changed; transaction rolled back';end if;
end $verification$;
COMMIT;
WITH readiness AS (-- Read-only administrator checks AFTER 007. No private rows returned.
select 'ux_columns_present' check_name,(select count(*)=4 from information_schema.columns where table_schema='public' and (table_name,column_name) in(('accounts','archived_at'),('salary_preferences','cards_hidden'),('salary_wishlist','deleted_at'),('obligations','cancelled_at'))) passed
union all select 'internal_v6_helpers_private',not has_function_privilege('authenticated','public.salary_command_v6(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_command_v6(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.salary_snapshot_v6(date,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_snapshot_v6(date,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.obligation_command_v6(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.data_command_v6(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.export_finance_v6()','EXECUTE')
union all select 'owner_apis_authorized',has_function_privilege('authenticated','public.salary_command(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_command(uuid,text,jsonb)','EXECUTE') and has_function_privilege('authenticated','public.salary_snapshot(date,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_snapshot(date,jsonb)','EXECUTE') and position('income_breakdown' in pg_get_functiondef('public.salary_snapshot(date,jsonb)'::regprocedure))>0 and position('''7''' in pg_get_functiondef('public.export_finance()'::regprocedure))>0
union all select 'cancelled_contracts_excluded',position('cancelled_at' in pg_get_viewdef('public.schedule_balances'::regclass,true))>0
union all select 'journals_balance',not exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0)
order by check_name)
SELECT CASE WHEN bool_and(passed) THEN 'MIGRATION_007_COMMITTED' ELSE 'MIGRATION_007_INCOMPLETE' END AS result, bool_and(passed) AS management_ready FROM readiness;
