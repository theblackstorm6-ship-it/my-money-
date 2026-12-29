-- COMPLETE migration 008 for the EXISTING My Money project after successful 007.
-- Run this entire file ONCE, with no text selected. Nothing needs editing.
-- Preserves authentication, authorized owner and all existing financial journals.
BEGIN;
DO $preflight$
begin
 if to_regprocedure('public.salary_command_v6(uuid,text,jsonb)') is null or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='accounts' and column_name='archived_at') then raise exception 'Complete migration 007 first';end if;
 if to_regprocedure('public.salary_command_v7(uuid,text,jsonb)') is not null or exists(select 1 from information_schema.columns where table_schema='public' and table_name='salary_rules' and column_name in('stopped_from','live_plan','legacy_obligation_id')) or exists(select 1 from information_schema.columns where table_schema='public' and ((table_name='obligations' and column_name='stopped_from') or (table_name='salary_wishlist' and column_name='cancelled_at'))) then raise exception '008 objects already exist. Do not rerun; inspect universal-lifecycle-readiness.sql';end if;
 if (select count(*) from public.authorized_users)<>1 then raise exception 'Expected exactly one existing authorized owner';end if;
end $preflight$;
CREATE TEMP TABLE my_money_008_preservation_guard ON COMMIT DROP AS
select (select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u) users_hash,
 (select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.user_id)::text,'[]')) from public.authorized_users o) owners_hash,
 (select md5(coalesce(jsonb_agg(to_jsonb(t) order by t.id)::text,'[]')) from public.transactions t) transactions_hash,
 (select md5(coalesce(jsonb_agg(to_jsonb(e) order by e.id)::text,'[]')) from public.ledger_entries e) entries_hash;
-- BEGIN ORIGINAL MIGRATION 008 (unchanged).
-- Universal planning lifecycle. Existing Auth, journals and owner are preserved.
-- Associations are ordinary contribution obligations + independent payout income.
alter table public.salary_rules add column stopped_from date;
alter table public.salary_rules add column live_plan boolean;
alter table public.salary_rules add column legacy_obligation_id uuid;
alter table public.salary_rules add constraint salary_rules_legacy_obligation_owner foreign key(legacy_obligation_id,user_id) references public.obligations(id,user_id);
alter table public.obligations add column stopped_from date;
alter table public.salary_wishlist add column cancelled_at timestamptz;

-- Compatibility adapter only: no new association subsystem or new financial journals.
create function public.sync_legacy_association_plans(p_uid uuid) returns void language plpgsql set search_path='' as $$
declare o public.obligations%rowtype;s public.payment_schedules%rowtype;r public.salary_rules%rowtype;pay record;sid uuid;m date;last_month date;
begin
 for o in select * from public.obligations where user_id=p_uid and kind='association' and cancelled_at is null loop
  select min(due_date),max(date_trunc('month',due_date)::date) into s.due_date,last_month from public.payment_schedules where obligation_id=o.id and direction='pay';
  if s.due_date is null then continue;end if;
  if not exists(select 1 from public.salary_rules where user_id=p_uid and series_id=o.id) then
   insert into public.salary_rules(user_id,series_id,effective_from,effective_to,title,kind,amount_minor,base_minor,recurring,essential,emoji,method,periods,due_day,legacy_obligation_id)
   values(p_uid,o.id,date_trunc('month',s.due_date)::date,last_month,o.title,'obligation',o.amount_minor/o.periods,o.amount_minor/o.periods,true,true,'🤝','cash',1,extract(day from s.due_date)::int,o.id);
   for s in select * from public.payment_schedules where obligation_id=o.id and direction='pay' and amount_minor<>o.amount_minor/o.periods loop
    insert into public.salary_overrides(user_id,series_id,month,patch) values(p_uid,o.id,date_trunc('month',s.due_date)::date,jsonb_build_object('amount_minor',s.amount_minor)) on conflict do nothing;
   end loop;
  end if;
  for s in select * from public.payment_schedules where obligation_id=o.id and direction='receive' loop
   if not exists(select 1 from public.salary_rules where user_id=p_uid and series_id=s.id) then
    insert into public.salary_rules(user_id,series_id,effective_from,effective_to,title,kind,income_type,amount_minor,base_minor,recurring,emoji,method,periods,due_day,legacy_obligation_id)
    values(p_uid,s.id,date_trunc('month',s.due_date)::date,date_trunc('month',s.due_date)::date,'قبض — '||left(o.title,110),'income','additional',s.amount_minor,s.amount_minor,false,'💰','cash',1,extract(day from s.due_date)::int,o.id);
   end if;
  end loop;
  for pay in select op.*,ps.direction,ps.due_date,ps.id schedule_id,ps.amount_minor planned from public.obligation_payments op join public.payment_schedules ps on ps.id=op.schedule_id where op.user_id=p_uid and ps.obligation_id=o.id loop
   sid:=case when pay.direction='pay' then o.id else pay.schedule_id end;m:=date_trunc('month',pay.due_date)::date;
   select * into r from public.salary_rules where user_id=p_uid and series_id=sid order by effective_from limit 1;
   insert into public.salary_payments(user_id,series_id,month,amount_minor,target_minor,snapshot,transaction_id)
   values(p_uid,sid,m,pay.amount_minor,pay.amount_minor,to_jsonb(r)||jsonb_build_object('amount_minor',pay.planned,'month',m,'due_date',pay.due_date),pay.transaction_id) on conflict(transaction_id) do nothing;
  end loop;
 end loop;
end$$;
revoke all on function public.sync_legacy_association_plans(uuid) from public,anon,authenticated;
do $$declare u uuid;begin for u in select user_id from public.authorized_users loop perform public.sync_legacy_association_plans(u);end loop;end$$;

alter function public.salary_occurrences(date) rename to salary_occurrences_v7;
revoke all on function public.salary_occurrences_v7(date) from public,anon,authenticated;
create function public.salary_occurrences(p_month date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();items jsonb:='[]';i jsonb;r public.salary_rules%rowtype;patch jsonb;stop date;cancelled boolean;planned numeric;expected numeric;settled numeric;actual numeric;original numeric;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 for i in select value from jsonb_array_elements(public.salary_occurrences_v7(p_month)) loop
  select * into r from public.salary_rules where user_id=uid and series_id=(i->>'series_id')::uuid and not archived and effective_from<=p_month and (effective_to is null or effective_to>=p_month) order by effective_from desc,created_at desc limit 1;
  select so.patch into patch from public.salary_overrides so where so.user_id=uid and so.series_id=(i->>'series_id')::uuid and so.month=p_month;
  select min(stopped_from) into stop from public.salary_rules where user_id=uid and series_id=(i->>'series_id')::uuid;
  original:=(i->>'amount_minor')::numeric;settled:=(i->>'settled_minor')::numeric;actual:=(i->>'paid_minor')::numeric;
  if coalesce(r.live_plan,false) or coalesce((patch->>'live_plan')::boolean,false) then
   i:=i||case when coalesce(r.live_plan,false) then to_jsonb(r) else '{}'::jsonb end||coalesce(patch,'{}');
   planned:=(i->>'amount_minor')::numeric;
  else planned:=original;end if;
  cancelled:=coalesce((patch->>'cancelled')::boolean,false) or (stop is not null and stop<=p_month and not coalesce((patch->>'allow_stopped_occurrence')::boolean,false));
  expected:=case when cancelled then settled else greatest(planned,settled) end;
  items:=items||jsonb_build_array(i||jsonb_build_object('series_id',i->>'series_id','month',p_month,'original_amount_minor',original::text,'planned_minor',planned::text,'amount_minor',expected::text,'base_minor',case when cancelled then expected::text else coalesce(i->>'base_minor',planned::text) end,'remaining_minor',case when cancelled then '0' else greatest(expected-settled,0)::text end,'paid_minor',actual::text,'settled_minor',settled::text,'effective_cash_minor',(actual+case when cancelled then 0 else greatest(expected-settled,0) end)::text,'effective_income_minor',(actual+case when cancelled then 0 else greatest(expected-settled,0) end)::text,'closed',cancelled or coalesce((i->>'closed')::boolean,false),'cancelled',cancelled,'stopped_from',stop,'due_date',p_month+least((i->>'due_day')::int,extract(day from p_month+interval '1 month - 1 day')::int)-1));
 end loop;return items;
end$$;
revoke all on function public.salary_occurrences(date) from public,anon;
grant execute on function public.salary_occurrences(date) to authenticated;

-- The old schedule API honors the same plan/stop state. Originals remain intact.
create or replace view public.schedule_balances with(security_invoker=true) as
select ps.id,ps.user_id,ps.obligation_id,ps.due_date,ps.direction,eff.amount::bigint amount_minor,ps.sequence,o.title,o.kind,
 paid.amount::text paid_minor,greatest(eff.amount-case when bridge.found then settled.amount else paid.amount end,0)::text remaining_minor
from public.payment_schedules ps join public.obligations o on o.id=ps.obligation_id
cross join lateral(select coalesce(sum(op.amount_minor) filter(where j.original_id is null),0) amount from public.obligation_payments op left join public.journal_reversals j on j.original_id=op.transaction_id where op.schedule_id=ps.id)paid
cross join lateral(select exists(select 1 from public.salary_rules sr where sr.user_id=ps.user_id and sr.legacy_obligation_id=o.id and sr.series_id=case when ps.direction='pay' then o.id else ps.id end) found)bridge
left join lateral(select * from public.salary_rules sr where sr.user_id=ps.user_id and sr.series_id=case when ps.direction='pay' then o.id else ps.id end and not sr.archived and sr.effective_from<=date_trunc('month',ps.due_date)::date and (sr.effective_to is null or sr.effective_to>=date_trunc('month',ps.due_date)::date) order by sr.effective_from desc,sr.created_at desc limit 1)r on bridge.found
left join public.salary_overrides ov on ov.user_id=ps.user_id and ov.series_id=case when ps.direction='pay' then o.id else ps.id end and ov.month=date_trunc('month',ps.due_date)::date
cross join lateral(select min(stopped_from) stop from public.salary_rules sr where sr.user_id=ps.user_id and sr.series_id=case when ps.direction='pay' then o.id else ps.id end)st
cross join lateral(select coalesce(sum(sp.target_minor),0) amount from public.salary_payments sp left join public.journal_reversals j on j.original_id=sp.transaction_id where sp.user_id=ps.user_id and sp.series_id=case when ps.direction='pay' then o.id else ps.id end and sp.month=date_trunc('month',ps.due_date)::date and not sp.voided and j.original_id is null)settled
cross join lateral(select greatest(paid.amount,case when bridge.found then case when r.id is null or coalesce((ov.patch->>'cancelled')::boolean,false) or coalesce((ov.patch->>'skip')::boolean,false) or (st.stop<=date_trunc('month',ps.due_date)::date and not coalesce((ov.patch->>'allow_stopped_occurrence')::boolean,false)) then settled.amount else coalesce((ov.patch->>'amount_minor')::numeric,r.amount_minor) end when o.stopped_from<=date_trunc('month',ps.due_date)::date then paid.amount else greatest(ps.amount_minor-coalesce((ov.patch->>'legacy_cancelled_minor')::numeric,0),paid.amount) end) amount)eff
where o.cancelled_at is null;

-- Post/correct a cash receipt atomically, including historical schedule adapters.
create function public.post_managed_receipt(p_key uuid,p_data jsonb,p_previous uuid default null) returns jsonb language plpgsql set search_path='' as $$
declare uid uuid:=auth.uid();old public.salary_payments%rowtype;item jsonb;m date;sid uuid;cash uuid;amount bigint;target bigint;remaining bigint;other_settled bigint;planned bigint;tid uuid;receipt_id uuid;oid uuid;ps public.payment_schedules%rowtype;is_income boolean;
begin
 amount:=(p_data->>'amount_minor')::bigint;cash:=(p_data->>'account_id')::uuid;
 if p_previous is not null then
  select * into old from public.salary_payments where id=p_previous and user_id=uid and not voided;
  if not found or old.card_event_id is not null then raise exception 'Use the original card transaction correction';end if;
  m:=old.month;sid:=old.series_id;
 else m:=(p_data->>'month')::date;sid:=(p_data->>'series_id')::uuid;end if;
 select value into item from jsonb_array_elements(public.salary_occurrences(m)) where value->>'series_id'=sid::text;
 if item is null or item->>'method'<>'cash' then raise exception 'Cash item unavailable';end if;
 is_income:=item->>'kind'='income';planned:=(coalesce(item->>'planned_minor',item->>'amount_minor'))::bigint;
 if amount is null or amount<0 or amount>1000000000000 or not is_income and amount=0 or not exists(select 1 from public.accounts where user_id=uid and id=cash and kind in('cash','bank')) then raise exception 'Invalid payment';end if;
 if p_previous is not null then
  if old.transaction_id is not null then perform public.reverse_journal(gen_random_uuid(),old.transaction_id);else update public.salary_payments set voided=true where id=old.id;end if;
  other_settled:=greatest((item->>'settled_minor')::bigint-old.target_minor,0);
  target:=case when is_income then old.target_minor else least(amount,greatest(planned-other_settled,old.target_minor)) end;
 else
  remaining:=(item->>'remaining_minor')::bigint;
  if remaining<=0 or coalesce((item->>'cancelled')::boolean,false) then raise exception 'Restore the occurrence before paying';end if;
  target:=case when is_income then remaining else least(amount,remaining) end;
 end if;
 select sr.legacy_obligation_id into oid from public.salary_rules sr join public.obligations o on o.id=sr.legacy_obligation_id where sr.user_id=uid and sr.series_id=sid and o.kind='association' and o.cancelled_at is null limit 1;
 if oid is not null then select * into ps from public.payment_schedules where obligation_id=oid and user_id=uid and direction=case when is_income then 'receive' else 'pay' end and date_trunc('month',due_date)::date=m;end if;
 if amount>0 then
  if ps.id is not null then
   tid:=public.obligation_journal(p_key,'association',amount,case when is_income then cash else (select ledger_account_id from public.obligations where id=oid) end,case when is_income then (select ledger_account_id from public.obligations where id=oid) else cash end,item->>'title');
   insert into public.obligation_payments(user_id,schedule_id,transaction_id,amount_minor) values(uid,ps.id,tid,amount);
  else tid:=public.post_transaction(p_key,case when is_income then 'income' else 'expense' end,amount,case when not is_income then cash end,case when is_income then cash end,item->>'title');end if;
 end if;
 insert into public.salary_payments(user_id,series_id,month,amount_minor,target_minor,snapshot,transaction_id) values(uid,sid,m,amount,target,case when p_previous is null then item else old.snapshot end,tid) returning salary_payments.id into receipt_id;
 return jsonb_build_object('id',receipt_id,'transaction_id',tid);
end$$;
revoke all on function public.post_managed_receipt(uuid,jsonb,uuid) from public,anon,authenticated;

alter function public.salary_command(uuid,text,jsonb) rename to salary_command_v7;
revoke all on function public.salary_command_v7(uuid,text,jsonb) from public,anon,authenticated;
create function public.salary_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();req jsonb;old public.operation_requests%rowtype;r public.salary_rules%rowtype;w public.salary_wishlist%rowtype;item jsonb;data jsonb;result jsonb;sid uuid;m date;new_id uuid;card uuid;amount bigint;keep numeric;ce public.credit_events%rowtype;contract public.obligations%rowtype;tx public.transactions%rowtype;part bigint;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_key is null or p_data is null then raise exception 'Invalid request';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));req:=jsonb_build_array('salary',p_action,p_data);
 select * into old from public.operation_requests where user_id=uid and key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 if p_action in('item_remove','item_cancel_occurrence','item_stop','item_restore_occurrence','item_undo_stop','item_edit') then
  sid:=(p_data->>'series_id')::uuid;m:=(p_data->>'month')::date;
  if m is null or extract(day from m)<>1 or not exists(select 1 from public.salary_rules where user_id=uid and series_id=sid) then raise exception 'Item unavailable';end if;
  if p_action in('item_restore_occurrence','item_undo_stop') and exists(select 1 from public.salary_rules sr join public.accounts a on a.id=sr.card_id where sr.user_id=uid and sr.series_id=sid and not sr.archived and a.archived_at is not null) then raise exception 'Restore the archived card before using it';end if;
  if p_action='item_remove' then
   if exists(select 1 from public.salary_payments sp left join public.journal_reversals j on j.original_id=sp.transaction_id left join public.credit_events c on c.id=sp.card_event_id where sp.user_id=uid and sp.series_id=sid and not sp.voided and j.original_id is null and not coalesce(c.cancelled,false)) or exists(select 1 from public.salary_rules sr join public.plan_events pe on pe.item_id=sr.legacy_plan_id left join public.journal_reversals j on j.original_id=pe.transaction_id where sr.user_id=uid and sr.series_id=sid and pe.action in('spend','receive') and j.original_id is null) then raise exception 'Confirmed history must be corrected or reversed; use Stop to cancel unpaid future occurrences';end if;
   update public.salary_rules set archived=true where user_id=uid and series_id=sid;
  elsif p_action='item_stop' then update public.salary_rules set stopped_from=least(coalesce(stopped_from,m),m) where user_id=uid and series_id=sid;
  elsif p_action='item_undo_stop' then update public.salary_rules set stopped_from=null where user_id=uid and series_id=sid;
  elsif p_action in('item_cancel_occurrence','item_restore_occurrence') then
   insert into public.salary_overrides(user_id,series_id,month,patch) values(uid,sid,m,jsonb_build_object('cancelled',p_action='item_cancel_occurrence','allow_stopped_occurrence',p_action='item_restore_occurrence')) on conflict(user_id,series_id,month) do update set patch=(public.salary_overrides.patch-'skip')||excluded.patch;
  else
   select * into r from public.salary_rules where user_id=uid and series_id=sid and not archived and effective_from<=m and (effective_to is null or effective_to>=m) order by effective_from desc,created_at desc limit 1;
   if not found then raise exception 'Item unavailable';end if;
   data:=to_jsonb(r)||p_data;if data->>'method'='cash' then data:=jsonb_set(data,'{card_id}','null');end if;amount:=(data->>'amount_minor')::bigint;
   if length(trim(coalesce(data->>'title',''))) not between 1 and 120 or amount is null or amount not between 0 and 1000000000000 or data->>'kind' not in('income','obligation','optional') or data->>'method' not in('cash','visa','credit') or (data->>'periods')::int not between 1 and 120 or (data->>'due_day')::int not between 1 and 31 or length(coalesce(data->>'emoji',''))>16 or data->>'kind'='income' and data->>'method'<>'cash' then raise exception 'Invalid item';end if;
   card:=nullif(data->>'card_id','')::uuid;
   if data->>'method'<>'cash' and not exists(select 1 from public.credit_profiles cp join public.accounts a on a.id=cp.card_id where cp.card_id=card and cp.user_id=uid and a.archived_at is null) then raise exception 'Configured active card required';end if;
   if exists(select 1 from public.salary_payments sp left join public.journal_reversals j on j.original_id=sp.transaction_id left join public.credit_events c on c.id=sp.card_event_id where sp.user_id=uid and sp.series_id=sid and sp.month>=m and not sp.voided and j.original_id is null and not coalesce(c.cancelled,false)) and (data->>'kind'<>r.kind or data->>'method'<>r.method or card is distinct from r.card_id) then raise exception 'Correct confirmed payments before changing their financial method';end if;
   if (data->>'kind'<>r.kind or data->>'method'<>r.method or card is distinct from r.card_id) and exists(select 1 from jsonb_array_elements(public.salary_occurrences(m)) x where x->>'series_id'=sid::text and (x->>'settled_minor')::numeric>0) then raise exception 'Correct confirmed payments before changing their financial method';end if;
   if data->>'income_type'='salary' and exists(select 1 from public.salary_rules where user_id=uid and series_id<>sid and income_type='salary' and not archived and (effective_to is null or effective_to>=m) and (stopped_from is null or stopped_from>m)) then raise exception 'Edit the existing base salary';end if;
   if coalesce(p_data->>'scope','month')='month' then
    insert into public.salary_overrides(user_id,series_id,month,patch) values(uid,sid,m,(data-'id'-'user_id'-'series_id'-'effective_from'-'effective_to'-'archived')||'{"live_plan":true}') on conflict(user_id,series_id,month) do update set patch=public.salary_overrides.patch||excluded.patch;
   else
    update public.salary_rules set archived=true where user_id=uid and series_id=sid and effective_from>=m;
    update public.salary_rules set effective_to=(m-interval '1 month')::date where user_id=uid and series_id=sid and not archived and effective_from<m and (effective_to is null or effective_to>=m);
    insert into public.salary_rules(user_id,series_id,effective_from,effective_to,title,kind,income_type,amount_minor,base_minor,recurring,essential,emoji,method,card_id,periods,due_day,legacy_obligation_id,live_plan,stopped_from)
    values(uid,sid,m,case when not (data->>'recurring')::boolean then m when r.legacy_obligation_id is not null then r.effective_to end,data->>'title',data->>'kind',data->>'income_type',amount,amount,(data->>'recurring')::boolean,(data->>'essential')::boolean,data->>'emoji',data->>'method',case when data->>'method'<>'cash' then card end,(data->>'periods')::int,(data->>'due_day')::int,r.legacy_obligation_id,true,(select min(stopped_from) from public.salary_rules where user_id=uid and series_id=sid)) returning salary_rules.id into new_id;
    update public.salary_overrides set patch=jsonb_strip_nulls(jsonb_build_object('cancelled',patch->'cancelled','allow_stopped_occurrence',patch->'allow_stopped_occurrence')) where user_id=uid and series_id=sid and month=m;
   end if;
  end if;
  if p_action='item_remove' then update public.salary_wishlist set approved_series_id=null,approved_month=null where user_id=uid and approved_series_id=sid;
  elsif p_action='item_cancel_occurrence' then update public.salary_wishlist set cancelled_at=now() where user_id=uid and approved_series_id=sid and approved_month=m;
  elsif p_action='item_stop' then update public.salary_wishlist set cancelled_at=now() where user_id=uid and approved_series_id=sid and approved_month>=m;
  elsif p_action='item_restore_occurrence' then update public.salary_wishlist set cancelled_at=null where user_id=uid and approved_series_id=sid and approved_month=m;
  elsif p_action='item_undo_stop' then update public.salary_wishlist sw set cancelled_at=null where sw.user_id=uid and sw.approved_series_id=sid and not exists(select 1 from public.salary_overrides so where so.user_id=uid and so.series_id=sid and so.month=sw.approved_month and coalesce((so.patch->>'cancelled')::boolean,false));end if;
  result:=jsonb_build_object('series_id',sid,'month',m,'saved',true);
 elsif p_action='pay' and exists(select 1 from public.salary_rules sr join public.obligations o on o.id=sr.legacy_obligation_id where sr.user_id=uid and sr.series_id=(p_data->>'series_id')::uuid and o.kind='association') then result:=public.post_managed_receipt(p_key,p_data);
 elsif p_action='payment_edit' and p_data->>'source'='salary' then result:=public.post_managed_receipt(p_key,p_data,(p_data->>'id')::uuid);
 elsif p_action in('wish_cancel','wish_delete') then
  select * into w from public.salary_wishlist where id=(p_data->>'id')::uuid and user_id=uid and deleted_at is null;
  if not found then raise exception 'Wishlist unavailable';end if;
  if w.approved_series_id is not null then perform public.salary_command(gen_random_uuid(),'item_cancel_occurrence',jsonb_build_object('series_id',w.approved_series_id,'month',w.approved_month));end if;
  update public.salary_wishlist set cancelled_at=now(),deleted_at=case when p_action='wish_delete' then now() else deleted_at end where id=w.id;
  result:=jsonb_build_object('cancelled',true);
 elsif p_action='wish_edit' and exists(select 1 from public.salary_wishlist where id=(p_data->>'id')::uuid and user_id=uid and deleted_at is null and approved_series_id is not null) then
  select * into w from public.salary_wishlist where id=(p_data->>'id')::uuid and user_id=uid;
  perform public.salary_command(gen_random_uuid(),'item_edit',p_data||jsonb_build_object('series_id',w.approved_series_id,'month',w.approved_month,'scope','month'));
  update public.salary_wishlist set title=p_data->>'title',emoji=coalesce(p_data->>'emoji',emoji),amount_minor=(p_data->>'amount_minor')::bigint,method=p_data->>'method',card_id=nullif(p_data->>'card_id','')::uuid,periods=coalesce((p_data->>'periods')::int,1) where id=w.id;
  result:=jsonb_build_object('id',w.id);
 elsif p_action='wish_restore' then
  select * into w from public.salary_wishlist where id=(p_data->>'id')::uuid and user_id=uid and deleted_at is null;
  if w.approved_series_id is not null then perform public.salary_command(gen_random_uuid(),'item_restore_occurrence',jsonb_build_object('series_id',w.approved_series_id,'month',w.approved_month));end if;
  update public.salary_wishlist set cancelled_at=null where id=(p_data->>'id')::uuid and user_id=uid and deleted_at is null;
  if not found then raise exception 'Wishlist unavailable';end if;result:='{"restored":true}';
 elsif p_action='card_archive' then
  card:=(p_data->>'card_id')::uuid;
  if not exists(select 1 from public.accounts where id=card and user_id=uid and kind='credit_card') then raise exception 'Card unavailable';end if;
  if exists(select 1 from public.account_balances where id=card and balance_minor::numeric<>0) then raise exception 'Settle card balance and all outstanding installments before closing';end if;
  if exists(with months(mo) as(select distinct greatest(effective_from,date_trunc('month',now() at time zone 'Africa/Cairo')::date) from public.salary_rules where user_id=uid and card_id=card and not archived union select distinct (greatest(effective_from,date_trunc('month',now() at time zone 'Africa/Cairo')::date)+interval '1 month')::date from public.salary_rules where user_id=uid and card_id=card and recurring and not archived union select distinct so.month from public.salary_overrides so join public.salary_rules sr on sr.series_id=so.series_id and sr.user_id=so.user_id where sr.user_id=uid and sr.card_id=card and not sr.archived and so.month>=date_trunc('month',now() at time zone 'Africa/Cairo')::date) select 1 from months cross join lateral jsonb_array_elements(public.salary_occurrences(mo)) i where i->>'card_id'=card::text and i->>'method'<>'cash' and (i->>'remaining_minor')::numeric>0)
   or exists(select 1 from public.salary_wishlist where user_id=uid and card_id=card and deleted_at is null and cancelled_at is null and approved_series_id is null) then raise exception 'Cancel or change future card plans and wishlist items before closing';end if;
  update public.accounts set archived_at=now() where id=card;result:='{"archived":true}';
 elsif p_action='credit_due_cancel' then
  select cs.event_id,cs.remaining_minor::bigint into new_id,part from public.credit_due_state cs where cs.id=(p_data->>'due_id')::uuid and cs.user_id=uid and not cs.cancelled;
  if new_id is null or part<=0 then raise exception 'Unpaid installment unavailable';end if;
  select * into ce from public.credit_events where credit_events.id=new_id and user_id=uid;
  if ce.kind not in('purchase','installment') then raise exception 'Existing debt must be settled or rescheduled; cancellation does not forgive a debt';end if;
  result:=public.salary_command_v7(gen_random_uuid(),'credit_refund',jsonb_build_object('event_id',new_id,'amount_minor',part));
  -- Allocate the newly created refund to the selected unpaid due, not another month.
  delete from public.credit_applications where event_id=(result->>'id')::uuid and user_id=uid;
  insert into public.credit_applications(user_id,event_id,due_id,kind,amount_minor) values(uid,(result->>'id')::uuid,(p_data->>'due_id')::uuid,'refund',part);
 elsif p_action='credit_plan_stop' then
  select * into ce from public.credit_events where id=(p_data->>'event_id')::uuid and user_id=uid and not cancelled;
  m:=(p_data->>'month')::date;
  if not found or ce.kind not in('purchase','installment') or m is null or extract(day from m)<>1 then raise exception 'Select a recorded purchase plan and month';end if;
  select coalesce(sum(paid_minor::numeric),0)+coalesce(sum(remaining_minor::numeric) filter(where due_date<m),0) into keep from public.credit_due_state where event_id=ce.id;
  select keep+coalesce(sum(amount_minor),0) into keep from public.credit_events where reference_id=ce.id and kind='refund' and not cancelled;
  if keep=0 then result:=public.salary_command_v7(gen_random_uuid(),'credit_cancel',jsonb_build_object('event_id',ce.id));
  else result:=public.salary_command_v7(gen_random_uuid(),'credit_correct',jsonb_build_object('event_id',ce.id,'amount_minor',keep::bigint,'from_month',m,'periods',1));end if;
 elsif p_action in('legacy_contract_cancel','legacy_contract_stop') and exists(select 1 from public.obligations where id=(p_data->>'id')::uuid and user_id=uid and kind='association') then
  result:=public.salary_command(gen_random_uuid(),'item_stop',jsonb_build_object('series_id',p_data->>'id','month',coalesce(p_data->>'month',date_trunc('month',now() at time zone 'Africa/Cairo')::date::text)));
 elsif p_action='legacy_contract_edit' and exists(select 1 from public.obligations where id=(p_data->>'id')::uuid and user_id=uid and kind='association') then raise exception 'Edit contributions through the recurring planner item; payout is separate income';
 elsif p_action='legacy_due_cancel' then
  select ps.obligation_id,ps.remaining_minor::bigint,ps.due_date into sid,part,m from public.schedule_balances ps where ps.id=(p_data->>'schedule_id')::uuid and ps.user_id=uid;
  select * into contract from public.obligations where id=sid and user_id=uid and kind='installment' and cancelled_at is null;
  if not found or part<=0 then raise exception 'Only a genuinely cancelled/refunded installment can reduce a debt';end if;
  if exists(select 1 from public.credit_events where legacy_obligation_id=contract.id and not cancelled) then raise exception 'Manage this installment through its card';end if;
  if part>(select outstanding_minor::numeric from public.obligation_balances where id=sid) then raise exception 'Review installment balance';end if;
  select t.* into tx from public.transactions t join public.ledger_entries e on e.transaction_id=t.id where e.account_id=contract.ledger_account_id and t.user_id=uid and t.kind in('purchase_credit','obligation_opening') order by t.created_at limit 1;
  if not found then raise exception 'Original installment journal unavailable';end if;
  select e.account_id into card from public.ledger_entries e where e.transaction_id=tx.id and e.account_id<>contract.ledger_account_id;
  new_id:=public.obligation_journal(p_key,'balance_adjustment',part,contract.ledger_account_id,card,'إلغاء دفعة غير مدفوعة: '||left(contract.title,80));
  insert into public.salary_overrides(user_id,series_id,month,patch) values(uid,sid,date_trunc('month',m)::date,jsonb_build_object('legacy_cancelled_minor',part)) on conflict(user_id,series_id,month) do update set patch=public.salary_overrides.patch||jsonb_build_object('legacy_cancelled_minor',coalesce((public.salary_overrides.patch->>'legacy_cancelled_minor')::bigint,0)+part);
  result:=jsonb_build_object('transaction_id',new_id);
 elsif p_action in('legacy_installment_stop','legacy_contract_stop') then
  select * into contract from public.obligations where id=(p_data->>'id')::uuid and user_id=uid and cancelled_at is null;m:=(p_data->>'month')::date;
  if not found or m is null or extract(day from m)<>1 then raise exception 'Installment unavailable';end if;
  if exists(select 1 from public.credit_events where legacy_obligation_id=contract.id and not cancelled) then raise exception 'Manage this installment through its card';end if;
  select coalesce(sum(remaining_minor::numeric),0)::bigint into part from public.schedule_balances where obligation_id=contract.id and due_date>=m;
  if part>0 and contract.kind<>'installment' then raise exception 'Settle the actual debt before stopping its scheduled payments';end if;
  if part>0 then
   if part>(select outstanding_minor::numeric from public.obligation_balances where id=contract.id) then raise exception 'Review installment balance before cancelling';end if;
   select t.* into tx from public.transactions t join public.ledger_entries e on e.transaction_id=t.id where e.account_id=contract.ledger_account_id and t.user_id=uid and t.kind in('purchase_credit','obligation_opening') order by t.created_at limit 1;
   if not found then raise exception 'Original installment journal unavailable';end if;
   select e.account_id into card from public.ledger_entries e where e.transaction_id=tx.id and e.account_id<>contract.ledger_account_id;
   new_id:=public.obligation_journal(p_key,'balance_adjustment',part,contract.ledger_account_id,card,'إلغاء المتبقي من قسط: '||left(contract.title,80));
  end if;
  update public.obligations set stopped_from=least(coalesce(stopped_from,m),m) where id=contract.id;
  result:=jsonb_build_object('stopped',true,'transaction_id',new_id);
 else
  if p_action='legacy_contract_edit' and (exists(select 1 from public.obligations where id=(p_data->>'id')::uuid and user_id=uid and stopped_from is not null) or exists(select 1 from public.salary_overrides where user_id=uid and series_id=(p_data->>'id')::uuid and patch ? 'legacy_cancelled_minor')) then raise exception 'This contract has confirmed corrections; retain its history and create the replacement obligation separately';end if;
  if p_action='wish_approve' and exists(select 1 from public.salary_wishlist where id=(p_data->>'id')::uuid and user_id=uid and cancelled_at is not null) then raise exception 'Restore the cancelled wish before approving';end if;
  return public.salary_command_v7(p_key,p_action,p_data);
 end if;
 insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,req,result);return result;
end$$;
revoke all on function public.salary_command(uuid,text,jsonb) from public,anon;
grant execute on function public.salary_command(uuid,text,jsonb) to authenticated;

alter function public.obligation_command(uuid,text,jsonb) rename to obligation_command_v7;
revoke all on function public.obligation_command_v7(uuid,text,jsonb) from public,anon,authenticated;
create function public.obligation_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();old public.operation_requests%rowtype;req jsonb;ps public.payment_schedules%rowtype;o public.obligations%rowtype;r jsonb;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));req:=jsonb_build_array('obligation',p_action,p_data);
 select * into old from public.operation_requests where user_id=uid and key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 if p_action='create' and p_data->>'kind'='association' then raise exception 'Use a recurring obligation for contributions and a separate income item for payout';end if;
 if p_action='settle' then
  select * into ps from public.payment_schedules where id=(p_data->>'schedule_id')::uuid and user_id=uid;
  select * into o from public.obligations where id=ps.obligation_id and user_id=uid;
  if o.kind='association' then
   r:=public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',case when ps.direction='pay' then o.id else ps.id end,'month',date_trunc('month',ps.due_date)::date,'amount_minor',p_data->>'amount_minor','account_id',p_data->>'account_id'));
   insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,req,r);return r;
  end if;
 end if;
 return public.obligation_command_v7(p_key,p_action,p_data);
end$$;
revoke all on function public.obligation_command(uuid,text,jsonb) from public,anon;
grant execute on function public.obligation_command(uuid,text,jsonb) to authenticated;

alter function public.salary_snapshot(date,jsonb) rename to salary_snapshot_v7;
revoke all on function public.salary_snapshot_v7(date,jsonb) from public,anon,authenticated;
create function public.salary_snapshot(p_month date,p_scenario jsonb default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();s jsonb;b jsonb;due numeric;receive numeric;adjust numeric;parts jsonb;payments jsonb;overdue jsonb;notes jsonb;overdue_amount numeric;old_overdue numeric;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 s:=public.salary_snapshot_v7(p_month,p_scenario);b:=s->'income_breakdown';
 select coalesce(sum(sc.amount_minor) filter(where sc.direction='pay'),0),coalesce(sum(sc.amount_minor) filter(where sc.direction='receive'),0) into due,receive from public.schedule_balances sc where sc.user_id=uid and sc.kind='association' and date_trunc('month',sc.due_date)::date=p_month and exists(select 1 from public.salary_rules sr where sr.user_id=uid and sr.legacy_obligation_id=sc.obligation_id);
 adjust:=due-receive;
 select coalesce(jsonb_agg(value),'[]') into parts from jsonb_array_elements(b->'components') where not(value->>'source'='legacy_receivable' and exists(select 1 from public.payment_schedules ps join public.obligations o on o.id=ps.obligation_id where ps.id=nullif(value->>'schedule_id','')::uuid and ps.user_id=uid and o.kind='association' and exists(select 1 from public.salary_rules sr where sr.user_id=uid and sr.legacy_obligation_id=o.id)));
 select coalesce(jsonb_agg(value),'[]') into payments from jsonb_array_elements(s->'payments') where not(value->>'source'='legacy' and exists(select 1 from public.salary_payments sp where sp.user_id=uid and sp.transaction_id=nullif(value->>'transaction_id','')::uuid));
 select coalesce(jsonb_agg(value),'[]'),coalesce(sum((value->>'remaining_minor')::numeric),0) into overdue,overdue_amount from jsonb_array_elements(s->'overdue') where not(value->>'type'='legacy_schedule' and value->>'kind'='association' and exists(select 1 from public.salary_rules sr where sr.user_id=uid and sr.legacy_obligation_id=nullif(value->>'obligation_id','')::uuid));
 select coalesce(jsonb_agg(value),'[]') into notes from jsonb_array_elements(s->'notifications') where not(value->>'type'='legacy_schedule' and value->>'kind'='association' and exists(select 1 from public.salary_rules sr where sr.user_id=uid and sr.legacy_obligation_id=nullif(value->>'obligation_id','')::uuid));
 return s||jsonb_build_object('ux_version',8,'estimated_income_minor',((s->>'estimated_income_minor')::numeric-receive)::text,'effective_income_minor',((s->>'effective_income_minor')::numeric-receive)::text,'essential_minor',((s->>'essential_minor')::numeric-due)::text,'remaining_minor',((s->>'remaining_minor')::numeric+adjust)::text,'safe_minor',case when s->>'safe_minor' is null then null else ((s->>'safe_minor')::numeric+adjust)::text end,'income_breakdown',b||jsonb_build_object('collections_minor',((b->>'collections_minor')::numeric-receive)::text,'total_minor',((b->>'total_minor')::numeric-receive)::text,'effective_total_minor',((b->>'effective_total_minor')::numeric-receive)::text,'components',parts),'payments',payments,'overdue',overdue,'overdue_minor',overdue_amount::text,'notifications',notes,'legacy_schedules',coalesce((select jsonb_agg(value) from jsonb_array_elements(s->'legacy_schedules') where value->>'kind'<>'association'),'[]'),'legacy_contracts',coalesce((select jsonb_agg(value) from jsonb_array_elements(s->'legacy_contracts') where value->>'kind'<>'association'),'[]'));
end$$;
revoke all on function public.salary_snapshot(date,jsonb) from public,anon;
grant execute on function public.salary_snapshot(date,jsonb) to authenticated;

-- Legacy report balances/actuals remain ledger-derived; forecasts use the same lifecycle.
alter function public.finance_report(date,integer,integer) rename to finance_report_v7;
revoke all on function public.finance_report_v7(date,integer,integer) from public,anon,authenticated;
create function public.finance_report(p_month date,p_horizon integer default 6,p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare report jsonb;s jsonb;selected jsonb;forecast jsonb:='[]';m date;current_month date:=date_trunc('month',now() at time zone 'Africa/Cairo')::date;cash numeric;incoming numeric;outgoing numeric;expense numeric;i integer;
begin
 -- Prior wrapper validates owner, reporting period, horizon and pagination.
 report:=public.finance_report_v7(p_month,p_horizon,p_offset);selected:=public.salary_snapshot(p_month);cash:=(report->>'cash_minor')::numeric;
 for i in 0..p_horizon-1 loop
  m:=(current_month+make_interval(months=>i))::date;s:=public.salary_snapshot(m);
  select coalesce(sum((x->>'remaining_minor')::numeric) filter(where x->>'kind'='income'),0),coalesce(sum((x->>'remaining_minor')::numeric) filter(where x->>'kind'<>'income' and x->>'method'='cash'),0) into incoming,outgoing from jsonb_array_elements(s->'items') x;
  select incoming+coalesce(sum((x->>'remaining_minor')::numeric) filter(where x->>'direction'='receive'),0),outgoing+coalesce(sum((x->>'remaining_minor')::numeric) filter(where x->>'direction'='pay'),0) into incoming,outgoing from jsonb_array_elements(s->'legacy_schedules') x;
  select outgoing+coalesce(sum((x->>'remaining_minor')::numeric),0) into outgoing from jsonb_array_elements(s->'credit_dues') x;
  -- Prior unpaid costs are cash still owed, included once in the first month.
  if i=0 then select outgoing+coalesce(sum((x->>'remaining_minor')::numeric),0) into outgoing from jsonb_array_elements(s->'overdue') x where (x->>'due_date')::date<current_month;end if;
  cash:=cash+incoming-outgoing;
  forecast:=forecast||jsonb_build_array(jsonb_build_object('month',m,'incoming_minor',incoming::text,'outgoing_minor',outgoing::text,'closing_cash_minor',case when (s->>'unconfigured_card_minor')::numeric>0 then null else cash::text end));
 end loop;
 expense:=(selected->>'essential_minor')::numeric+(selected->>'optional_minor')::numeric+(selected->>'card_commitment_minor')::numeric;
 return report||jsonb_build_object('planner_version',8,'safe_to_spend_minor',selected->'safe_minor','expected_income_minor',selected->>'effective_income_minor','expected_expense_minor',expense::text,'expected_surplus_minor',selected->>'remaining_minor','forecast',forecast);
end$$;
revoke all on function public.finance_report(date,integer,integer) from public,anon;
grant execute on function public.finance_report(date,integer,integer) to authenticated;

alter function public.export_finance() rename to export_finance_v7;
revoke all on function public.export_finance_v7() from public,anon,authenticated;
create function public.export_finance() returns jsonb language plpgsql stable security definer set search_path='' as $$begin return jsonb_set(public.export_finance_v7(),'{schema_version}','8');end$$;
revoke all on function public.export_finance() from public,anon;
grant execute on function public.export_finance() to authenticated;
alter function public.data_command(uuid,text,jsonb) rename to data_command_v7;
revoke all on function public.data_command_v7(uuid,text,jsonb) from public,anon,authenticated;
create function public.data_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare payload jsonb;converted text;r jsonb;
begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_action='restore' then
  if p_data->>'payload_text' is null or octet_length(p_data->>'payload_text')>20000000 or encode(sha256(convert_to(p_data->>'payload_text','UTF8')),'hex') is distinct from p_data->>'sha256' then raise exception 'Invalid backup checksum or size';end if;
  payload:=(p_data->>'payload_text')::jsonb;
  if payload->>'schema_version'='8' then converted:=jsonb_set(payload,'{schema_version}','7')::text;p_data:=jsonb_build_object('payload_text',converted,'sha256',encode(sha256(convert_to(converted,'UTF8')),'hex'));end if;
 end if;
 r:=public.data_command_v7(p_key,p_action,p_data);
 if p_action='restore' then perform public.sync_legacy_association_plans(auth.uid());end if;
 return r;
end$$;
revoke all on function public.data_command(uuid,text,jsonb) from public,anon;
grant execute on function public.data_command(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';

-- END ORIGINAL MIGRATION 008.
DO $verification$
declare item record;
begin
 for item in select * from (-- Read-only administrator checks AFTER 008. Returns booleans only; no private records.
select 'lifecycle_columns_present' check_name,(select count(*)=5 from information_schema.columns where table_schema='public' and (table_name,column_name) in(('salary_rules','stopped_from'),('salary_rules','live_plan'),('salary_rules','legacy_obligation_id'),('obligations','stopped_from'),('salary_wishlist','cancelled_at'))) passed
union all select 'internal_helpers_private',not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (p.proname in('salary_command_v7','salary_snapshot_v7','salary_occurrences_v7','obligation_command_v7','export_finance_v7','data_command_v7','sync_legacy_association_plans','post_managed_receipt','finance_report_v7')) and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE')))
union all select 'owner_apis_authorized',has_function_privilege('authenticated','public.salary_command(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_command(uuid,text,jsonb)','EXECUTE') and has_function_privilege('authenticated','public.salary_snapshot(date,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_snapshot(date,jsonb)','EXECUTE') and position('''8''' in pg_get_functiondef('public.export_finance()'::regprocedure))>0
union all select 'recurring_lifecycle_installed',position('item_stop' in pg_get_functiondef('public.salary_command(uuid,text,jsonb)'::regprocedure))>0 and position('allow_stopped_occurrence' in pg_get_functiondef('public.salary_occurrences(date)'::regprocedure))>0 and position('stopped_from' in pg_get_viewdef('public.schedule_balances'::regclass,true))>0 and position('planner_version' in pg_get_functiondef('public.finance_report(date,integer,integer)'::regprocedure))>0
union all select 'legacy_contributions_normalized',not exists(select 1 from public.obligations o where o.kind='association' and o.cancelled_at is null and exists(select 1 from public.payment_schedules ps where ps.obligation_id=o.id and ps.direction='pay') and not exists(select 1 from public.salary_rules r where r.user_id=o.user_id and r.series_id=o.id and r.legacy_obligation_id=o.id))
union all select 'financial_rls_preserved',not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname in('salary_rules','salary_overrides','salary_payments','salary_wishlist','credit_events','credit_dues','credit_applications','obligations','payment_schedules','obligation_payments','transactions','ledger_entries','accounts') and not c.relrowsecurity)
union all select 'no_direct_financial_writes',not exists(select 1 from information_schema.role_table_grants where table_schema='public' and grantee in('anon','authenticated') and privilege_type in('INSERT','UPDATE','DELETE','TRUNCATE'))
union all select 'journals_balance',not exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0)
order by check_name) checks loop
  if item.passed is distinct from true then raise exception 'Readiness failed: %. Transaction rolled back.',item.check_name;end if;
 end loop;
 if not exists(select 1 from pg_temp.my_money_008_preservation_guard g where
 g.users_hash=(select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u)
 and g.owners_hash=(select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.user_id)::text,'[]')) from public.authorized_users o)
 and g.transactions_hash=(select md5(coalesce(jsonb_agg(to_jsonb(t) order by t.id)::text,'[]')) from public.transactions t)
 and g.entries_hash=(select md5(coalesce(jsonb_agg(to_jsonb(e) order by e.id)::text,'[]')) from public.ledger_entries e)
 ) then raise exception 'Authentication, owner or confirmed journal changed; transaction rolled back';end if;
end $verification$;
COMMIT;
WITH readiness AS (-- Read-only administrator checks AFTER 008. Returns booleans only; no private records.
select 'lifecycle_columns_present' check_name,(select count(*)=5 from information_schema.columns where table_schema='public' and (table_name,column_name) in(('salary_rules','stopped_from'),('salary_rules','live_plan'),('salary_rules','legacy_obligation_id'),('obligations','stopped_from'),('salary_wishlist','cancelled_at'))) passed
union all select 'internal_helpers_private',not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (p.proname in('salary_command_v7','salary_snapshot_v7','salary_occurrences_v7','obligation_command_v7','export_finance_v7','data_command_v7','sync_legacy_association_plans','post_managed_receipt','finance_report_v7')) and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE')))
union all select 'owner_apis_authorized',has_function_privilege('authenticated','public.salary_command(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_command(uuid,text,jsonb)','EXECUTE') and has_function_privilege('authenticated','public.salary_snapshot(date,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_snapshot(date,jsonb)','EXECUTE') and position('''8''' in pg_get_functiondef('public.export_finance()'::regprocedure))>0
union all select 'recurring_lifecycle_installed',position('item_stop' in pg_get_functiondef('public.salary_command(uuid,text,jsonb)'::regprocedure))>0 and position('allow_stopped_occurrence' in pg_get_functiondef('public.salary_occurrences(date)'::regprocedure))>0 and position('stopped_from' in pg_get_viewdef('public.schedule_balances'::regclass,true))>0 and position('planner_version' in pg_get_functiondef('public.finance_report(date,integer,integer)'::regprocedure))>0
union all select 'legacy_contributions_normalized',not exists(select 1 from public.obligations o where o.kind='association' and o.cancelled_at is null and exists(select 1 from public.payment_schedules ps where ps.obligation_id=o.id and ps.direction='pay') and not exists(select 1 from public.salary_rules r where r.user_id=o.user_id and r.series_id=o.id and r.legacy_obligation_id=o.id))
union all select 'financial_rls_preserved',not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname in('salary_rules','salary_overrides','salary_payments','salary_wishlist','credit_events','credit_dues','credit_applications','obligations','payment_schedules','obligation_payments','transactions','ledger_entries','accounts') and not c.relrowsecurity)
union all select 'no_direct_financial_writes',not exists(select 1 from information_schema.role_table_grants where table_schema='public' and grantee in('anon','authenticated') and privilege_type in('INSERT','UPDATE','DELETE','TRUNCATE'))
union all select 'journals_balance',not exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0)
order by check_name)
SELECT CASE WHEN bool_and(passed) THEN 'MIGRATION_008_COMMITTED' ELSE 'MIGRATION_008_INCOMPLETE' END AS result, bool_and(passed) AS lifecycle_ready FROM readiness;
