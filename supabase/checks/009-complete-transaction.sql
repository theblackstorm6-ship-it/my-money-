-- COMPLETE migration 009 for the EXISTING My Money project after successful 008.
-- Run this entire file ONCE, with no text selected. Nothing needs editing.
-- Preserves authentication, authorized owner and all existing financial journals.
BEGIN;
DO $preflight$
begin
 if to_regprocedure('public.salary_command_v7(uuid,text,jsonb)') is null or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='salary_rules' and column_name='stopped_from') then raise exception 'Complete migration 008 first';end if;
 if to_regprocedure('public.salary_command_v8(uuid,text,jsonb)') is not null or exists(select 1 from information_schema.columns where table_schema='public' and table_name='salary_rules' and column_name in('payment_channel','cash_share_minor')) or exists(select 1 from information_schema.columns where table_schema='public' and ((table_name='salary_payments' and column_name='payment_channel') or (table_name='salary_wishlist' and column_name='payment_channel'))) then raise exception '009 objects already exist. Do not rerun; inspect payment-allocation-readiness.sql';end if;
 if (select count(*) from public.authorized_users)<>1 then raise exception 'Expected exactly one existing authorized owner';end if;
end $preflight$;
CREATE TEMP TABLE my_money_009_preservation_guard ON COMMIT DROP AS
select (select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u) users_hash,
 (select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.user_id)::text,'[]')) from public.authorized_users o) owners_hash,
 (select md5(coalesce(jsonb_agg(to_jsonb(t) order by t.id)::text,'[]')) from public.transactions t) transactions_hash,
 (select md5(coalesce(jsonb_agg(to_jsonb(e) order by e.id)::text,'[]')) from public.ledger_entries e) entries_hash;
-- BEGIN ORIGINAL MIGRATION 009 (unchanged).
-- Additive payment planning. Legacy visa remains CREDIT, never debit.
-- Cash/debit/bank plans share the existing immediate-expense ledger path.
alter table public.salary_rules add column payment_channel text check(payment_channel in('cash','debit','bank','split'));
alter table public.salary_rules add column cash_share_minor bigint check(cash_share_minor>=0);
alter table public.salary_wishlist add column payment_channel text check(payment_channel in('cash','debit','bank','split'));
alter table public.salary_wishlist add column cash_share_minor bigint check(cash_share_minor>=0);
alter table public.salary_payments add column payment_channel text check(payment_channel in('cash','debit','bank'));
alter function public.salary_occurrences(date) rename to salary_occurrences_v8;
revoke all on function public.salary_occurrences_v8(date) from public,anon,authenticated;
create function public.salary_occurrences(p_month date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare items jsonb:='[]';i jsonb;r public.salary_rules%rowtype;p jsonb;
begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 for i in select value from jsonb_array_elements(public.salary_occurrences_v8(p_month)) loop
  select * into r from public.salary_rules where user_id=auth.uid() and series_id=(i->>'series_id')::uuid and not archived and effective_from<=p_month and (effective_to is null or effective_to>=p_month) order by effective_from desc,created_at desc limit 1;
  select patch into p from public.salary_overrides where user_id=auth.uid() and series_id=(i->>'series_id')::uuid and month=p_month;
  items:=items||jsonb_build_array(i||jsonb_build_object('payment_channel',coalesce(p->>'payment_channel',r.payment_channel,'cash'),'cash_share_minor',coalesce((p->>'cash_share_minor')::bigint,r.cash_share_minor,0)::text));
 end loop;return items;
end$$;
revoke all on function public.salary_occurrences(date) from public,anon;
grant execute on function public.salary_occurrences(date) to authenticated;

alter function public.salary_command(uuid,text,jsonb) rename to salary_command_v8;
revoke all on function public.salary_command_v8(uuid,text,jsonb) from public,anon,authenticated;
create function public.salary_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();req jsonb;old public.operation_requests%rowtype;result jsonb;data jsonb:=p_data;channel text;share bigint;total bigint;sid uuid;m date;item jsonb;part jsonb;receipt jsonb;payment public.salary_payments%rowtype;wish public.salary_wishlist%rowtype;aid uuid;source_id uuid;destination_id uuid;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_key is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid request';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));req:=jsonb_build_array('salary',p_action,p_data);
 select * into old from public.operation_requests where user_id=uid and key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 if p_action='legacy_payment_channel' then
  sid:=(data->>'obligation_id')::uuid;m:=(data->>'month')::date;channel:=data->>'payment_channel';
  if channel is null or channel not in('cash','debit','bank') or m is null or extract(day from m)<>1 or not exists(select 1 from public.obligations where id=sid and user_id=uid and cancelled_at is null) then raise exception 'Invalid legacy payment allocation';end if;
  insert into public.salary_overrides(user_id,series_id,month,patch) values(uid,sid,m,case when data->>'scope'='forward' then jsonb_build_object('legacy_forward_channel',channel) else jsonb_build_object('legacy_payment_channel',channel) end) on conflict(user_id,series_id,month) do update set patch=public.salary_overrides.patch||excluded.patch;
  result:=jsonb_build_object('saved',true);
 elsif p_action='legacy_pay' then
  channel:=data->>'payment_channel';aid:=(data->>'account_id')::uuid;
  if channel is null or channel not in('cash','debit','bank') or not exists(select 1 from public.accounts where user_id=uid and id=aid and archived_at is null and kind=case when channel='cash' then 'cash' else 'bank' end) then raise exception 'Payment method and account do not match';end if;
  result:=public.obligation_command(gen_random_uuid(),'settle',data);
 elsif p_action='withdrawal' then
  source_id:=(data->>'source_id')::uuid;destination_id:=(data->>'destination_id')::uuid;
  if not exists(select 1 from public.accounts where user_id=uid and id=source_id and kind='bank' and archived_at is null) or not exists(select 1 from public.accounts where user_id=uid and id=destination_id and kind='cash' and archived_at is null) then raise exception 'Withdrawal requires bank source and cash destination';end if;
  result:=jsonb_build_object('transaction_id',public.post_transaction(p_key,'transfer',(data->>'amount_minor')::bigint,source_id,destination_id,coalesce(nullif(data->>'title',''),'Cash withdrawal')));
 elsif p_action='pay_split' then
  sid:=(data->>'series_id')::uuid;m:=(data->>'month')::date;
  select value into item from jsonb_array_elements(public.salary_occurrences(m)) where value->>'series_id'=sid::text;
  if item is null or item->>'kind'='income' or item->>'method'<>'cash' or jsonb_typeof(data->'parts') is distinct from 'array' or jsonb_array_length(data->'parts')<>2 then raise exception 'Invalid split payment';end if;
  if (select count(distinct value->>'payment_channel') from jsonb_array_elements(data->'parts'))<>2 then raise exception 'Use separate cash and debit parts';end if;
  result:='{"payments":[]}'::jsonb;
  for part in select value from jsonb_array_elements(data->'parts') loop
   if part->>'payment_channel' not in('cash','debit') or part->>'payment_channel' is null or (part->>'amount_minor')::bigint is null or (part->>'amount_minor')::bigint<=0 then raise exception 'Invalid split part';end if;
   receipt:=public.salary_command(gen_random_uuid(),'pay',part||jsonb_build_object('series_id',sid,'month',m));
   result:=jsonb_set(result,'{payments}',result->'payments'||jsonb_build_array(receipt));
  end loop;
 elsif p_action='payment_edit' and data->>'source'='legacy' then
  aid:=(data->>'account_id')::uuid;
  select coalesce(data->>'payment_channel',(select r.request->2->>'payment_channel' from public.operation_requests r where r.user_id=uid and r.result->>'transaction_id'=data->>'transaction_id' and r.request->2->>'payment_channel' in('cash','debit','bank') order by r.created_at desc limit 1),case when exists(select 1 from public.accounts where id=aid and user_id=uid and kind='cash') then 'cash' else 'bank' end) into channel;
  if not exists(select 1 from public.accounts where id=aid and user_id=uid and archived_at is null and kind=case when channel='cash' then 'cash' else 'bank' end) then raise exception 'Payment method and account do not match';end if;
  result:=public.salary_command_v8(gen_random_uuid(),p_action,data);
  insert into public.operation_requests(user_id,key,request,result) values(uid,gen_random_uuid(),jsonb_build_array('salary','allocation_annotation',jsonb_build_object('payment_channel',channel)),result);
 elsif p_action in('pay','payment_edit') then
  if p_action='payment_edit' and data->>'source'<>'salary' then return public.salary_command_v8(p_key,p_action,p_data);end if;
  if p_action='payment_edit' then
   select * into payment from public.salary_payments where id=(data->>'id')::uuid and user_id=uid;
   sid:=payment.series_id;m:=payment.month;
  else sid:=(data->>'series_id')::uuid;m:=(data->>'month')::date;end if;
  select value into item from jsonb_array_elements(public.salary_occurrences(m)) where value->>'series_id'=sid::text;
  if item is null then raise exception 'Item unavailable';end if;
  if item->>'method'<>'cash' then return public.salary_command_v8(p_key,p_action,p_data);end if;
  aid:=(data->>'account_id')::uuid;
  channel:=coalesce(data->>'payment_channel',payment.payment_channel,case when item->>'payment_channel' in('debit','bank') then item->>'payment_channel' end,case when exists(select 1 from public.accounts where id=aid and user_id=uid and kind='bank') then 'bank' else 'cash' end);
  if channel not in('cash','debit','bank') or channel is null or not exists(select 1 from public.accounts where id=aid and user_id=uid and archived_at is null and kind=case when channel='cash' then 'cash' else 'bank' end) then raise exception 'Payment method and account do not match';end if;
  -- Delegate existing atomic posting/correction; actual amounts retain their own channel.
  result:=public.salary_command_v8(gen_random_uuid(),p_action,p_data);
  update public.salary_payments set payment_channel=channel where id=(result->>'id')::uuid and user_id=uid;
 elsif p_action in('item_create','item_edit','wish_create','wish_edit','wish_approve') then
  if p_action like 'wish_%' and p_action<>'wish_create' then select * into wish from public.salary_wishlist where id=(data->>'id')::uuid and user_id=uid;end if;
  channel:=case when data ? 'payment_channel' then data->>'payment_channel' else wish.payment_channel end;
  if data->>'method' in('debit','bank','split') then channel:=data->>'method';data:=jsonb_set(data,'{method}','"cash"');end if;
  if coalesce(data->>'method',wish.method) in('visa','credit') then channel:=null;end if;
  share:=coalesce((data->>'cash_share_minor')::bigint,wish.cash_share_minor,0);total:=coalesce((data->>'amount_minor')::bigint,wish.amount_minor);
  if p_action='item_edit' then
   select value into item from jsonb_array_elements(public.salary_occurrences((data->>'month')::date)) where value->>'series_id'=data->>'series_id';
   total:=coalesce((data->>'amount_minor')::bigint,(item->>'planned_minor')::bigint,(item->>'amount_minor')::bigint);
   share:=coalesce((data->>'cash_share_minor')::bigint,(item->>'cash_share_minor')::bigint,0);
   if coalesce(data->>'method',item->>'method')='cash' then channel:=coalesce(channel,item->>'payment_channel','cash');else channel:=null;end if;
  end if;
  if channel is not null and (channel not in('cash','debit','bank','split') or channel='split' and (share<0 or share>total) or coalesce(data->>'method',wish.method)<>'cash' and channel<>'cash') then raise exception 'Invalid payment allocation';end if;
  result:=public.salary_command_v8(gen_random_uuid(),p_action,data);
  if p_action in('item_create','item_edit') then
   sid:=(result->>'series_id')::uuid;m:=(data->>'month')::date;
  else
   select * into wish from public.salary_wishlist where id=coalesce((result->>'id')::uuid,(data->>'id')::uuid) and user_id=uid;
   update public.salary_wishlist set payment_channel=channel,cash_share_minor=share where id=wish.id;
   sid:=wish.approved_series_id;m:=wish.approved_month;
  end if;
  if sid is not null then
   if p_action='item_edit' and coalesce(data->>'scope','month')='month' or p_action='wish_edit' then
    insert into public.salary_overrides(user_id,series_id,month,patch) values(uid,sid,m,jsonb_build_object('payment_channel',coalesce(channel,'cash'),'cash_share_minor',share)) on conflict(user_id,series_id,month) do update set patch=public.salary_overrides.patch||excluded.patch;
   else update public.salary_rules set payment_channel=channel,cash_share_minor=share where user_id=uid and series_id=sid and not archived and effective_from=m;end if;
  end if;
 else return public.salary_command_v8(p_key,p_action,p_data);
 end if;
 insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,req,result);return result;
end$$;
revoke all on function public.salary_command(uuid,text,jsonb) from public,anon;
grant execute on function public.salary_command(uuid,text,jsonb) to authenticated;

-- Older debt UI/API accepts explicit cash/debit/bank channels with the same account validation.
alter function public.obligation_command(uuid,text,jsonb) rename to obligation_command_v8;
revoke all on function public.obligation_command_v8(uuid,text,jsonb) from public,anon,authenticated;
create function public.obligation_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare channel text:=p_data->>'payment_channel';begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 if p_action='settle' and channel is not null and (channel not in('cash','debit','bank') or not exists(select 1 from public.accounts where id=(p_data->>'account_id')::uuid and user_id=auth.uid() and archived_at is null and kind=case when channel='cash' then 'cash' else 'bank' end)) then raise exception 'Payment method and account do not match';end if;
 return public.obligation_command_v8(p_key,p_action,p_data);
end$$;
revoke all on function public.obligation_command(uuid,text,jsonb) from public,anon;
grant execute on function public.obligation_command(uuid,text,jsonb) to authenticated;

-- Allocation is calculated from confirmed server receipts plus unconfirmed plan amounts.
alter function public.salary_snapshot(date,jsonb) rename to salary_snapshot_v8;
revoke all on function public.salary_snapshot_v8(date,jsonb) from public,anon,authenticated;
create function public.salary_snapshot(p_month date,p_scenario jsonb default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s jsonb;i jsonb;channel text;cash_paid numeric;debit_paid numeric;bank_paid numeric;cash_settled numeric;remaining numeric;cash_remaining numeric;debit_remaining numeric;bank_remaining numeric;cp numeric:=0;dp numeric:=0;bp numeric:=0;cr numeric:=0;dr numeric:=0;br numeric:=0;lines jsonb:='[]';a jsonb;legacy_rows jsonb:='[]';legacy_paid numeric;payments jsonb:='[]';
begin
 s:=public.salary_snapshot_v8(p_month,p_scenario);
 for i in select value from jsonb_array_elements(s->'items') where value->>'kind'<>'income' and value->>'method'='cash' loop
  channel:=i->>'payment_channel';remaining:=(i->>'remaining_minor')::numeric;
  select coalesce(sum(sp.amount_minor) filter(where coalesce(sp.payment_channel,case when ac.kind='bank' then 'bank' else 'cash' end)='cash'),0),coalesce(sum(sp.amount_minor) filter(where coalesce(sp.payment_channel,case when ac.kind='bank' then 'bank' else 'cash' end)='debit'),0),coalesce(sum(sp.amount_minor) filter(where coalesce(sp.payment_channel,case when ac.kind='bank' then 'bank' else 'cash' end)='bank'),0),coalesce(sum(sp.target_minor) filter(where coalesce(sp.payment_channel,case when ac.kind='bank' then 'bank' else 'cash' end)='cash'),0)
  into cash_paid,debit_paid,bank_paid,cash_settled from public.salary_payments sp left join public.journal_reversals j on j.original_id=sp.transaction_id left join public.transactions t on t.id=sp.transaction_id left join public.accounts ac on ac.id=t.source_id where sp.user_id=auth.uid() and sp.series_id=(i->>'series_id')::uuid and sp.month=p_month and not sp.voided and j.original_id is null and sp.card_event_id is null;
  select cash_paid+coalesce(sum(pe.amount_minor) filter(where ac.kind='cash'),0),bank_paid+coalesce(sum(pe.amount_minor) filter(where ac.kind='bank'),0),cash_settled+coalesce(sum(pe.amount_minor) filter(where ac.kind='cash'),0) into cash_paid,bank_paid,cash_settled from public.plan_events pe join public.transactions tx on tx.id=pe.transaction_id left join public.accounts ac on ac.id=tx.source_id left join public.journal_reversals j on j.original_id=tx.id where pe.user_id=auth.uid() and pe.item_id=nullif(i->>'legacy_plan_id','')::uuid and pe.action='spend' and j.original_id is null;
  -- Legacy plan receipts may predate salary_payments; retain their actual total.
  cash_paid:=cash_paid+greatest((i->>'paid_minor')::numeric-cash_paid-debit_paid-bank_paid,0);
  cash_remaining:=case when channel='cash' then remaining when channel='split' then least(remaining,greatest((i->>'cash_share_minor')::numeric-cash_settled,0)) else 0 end;
  debit_remaining:=case when channel='debit' then remaining when channel='split' then remaining-cash_remaining else 0 end;
  bank_remaining:=case when channel='bank' then remaining else 0 end;
  cp:=cp+cash_paid;dp:=dp+debit_paid;bp:=bp+bank_paid;cr:=cr+cash_remaining;dr:=dr+debit_remaining;br:=br+bank_remaining;
  lines:=lines||jsonb_build_array(jsonb_build_object('series_id',i->>'series_id','title',i->>'title','channel',channel,'cash_minor',(cash_paid+cash_remaining)::text,'debit_minor',(debit_paid+debit_remaining)::text,'bank_minor',(bank_paid+bank_remaining)::text,'remaining_minor',remaining::text));
 end loop;
 -- Credit repayments are assigned to the bank once, never a second expense.
 bp:=bp+(s->>'card_commitment_minor')::numeric-(s->>'card_outstanding_minor')::numeric;br:=br+(s->>'card_outstanding_minor')::numeric;
 for i in select value from jsonb_array_elements(s->'legacy_schedules') loop
  select coalesce((select so.patch->>'legacy_payment_channel' from public.salary_overrides so where so.user_id=auth.uid() and so.series_id=(i->>'obligation_id')::uuid and so.month=p_month),(select so.patch->>'legacy_forward_channel' from public.salary_overrides so where so.user_id=auth.uid() and so.series_id=(i->>'obligation_id')::uuid and so.month<=p_month and so.patch ? 'legacy_forward_channel' order by so.month desc limit 1),'bank') into channel;
  legacy_rows:=legacy_rows||jsonb_build_array(i||jsonb_build_object('payment_channel',channel));
  if i->>'direction'<>'pay' then continue;end if;
  remaining:=(i->>'remaining_minor')::numeric;legacy_paid:=(i->>'amount_minor')::numeric-remaining;
  select coalesce(sum(op.amount_minor) filter(where coalesce(req.channel,case when ac.kind='cash' then 'cash' else 'bank' end)='cash'),0),coalesce(sum(op.amount_minor) filter(where req.channel='debit'),0),coalesce(sum(op.amount_minor) filter(where coalesce(req.channel,case when ac.kind='cash' then 'cash' else 'bank' end)='bank'),0) into cash_paid,debit_paid,bank_paid
  from public.obligation_payments op left join public.journal_reversals j on j.original_id=op.transaction_id join public.transactions tx on tx.id=op.transaction_id left join public.accounts ac on ac.id=tx.source_id left join lateral(select r.request->2->>'payment_channel' channel from public.operation_requests r where r.user_id=auth.uid() and r.result->>'transaction_id'=tx.id::text and r.request->2->>'payment_channel' in('cash','debit','bank') order by r.created_at desc limit 1)req on true where op.user_id=auth.uid() and op.schedule_id=(i->>'id')::uuid and j.original_id is null;
  bank_paid:=bank_paid+greatest(legacy_paid-cash_paid-debit_paid-bank_paid,0);
  cp:=cp+cash_paid;dp:=dp+debit_paid;bp:=bp+bank_paid;
  if channel='cash' then cr:=cr+remaining;elsif channel='debit' then dr:=dr+remaining;else br:=br+remaining;end if;
  lines:=lines||jsonb_build_array(jsonb_build_object('series_id',i->>'id','title',i->>'title','channel',channel,'cash_minor',(cash_paid+case when channel='cash' then remaining else 0 end)::text,'debit_minor',(debit_paid+case when channel='debit' then remaining else 0 end)::text,'bank_minor',(bank_paid+case when channel='bank' then remaining else 0 end)::text,'remaining_minor',remaining::text));
 end loop;
 for i in select value from jsonb_array_elements(s->'payments') loop
  if nullif(i->>'card_event_id','') is null then
   select coalesce(i->>'payment_channel',(select r.request->2->>'payment_channel' from public.operation_requests r where r.user_id=auth.uid() and r.result->>'transaction_id'=i->>'transaction_id' and r.request->2->>'payment_channel' in('cash','debit','bank') order by r.created_at desc limit 1),case when exists(select 1 from public.accounts ac where ac.id=nullif(i->>'account_id','')::uuid and ac.user_id=auth.uid() and ac.kind='bank') then 'bank' else 'cash' end) into channel;
   i:=i||jsonb_build_object('payment_channel',channel);
  end if;
  payments:=payments||jsonb_build_array(i);
 end loop;
 a:=jsonb_build_object('cash_planned_minor',(cp+cr)::text,'cash_paid_minor',cp::text,'cash_required_minor',cr::text,'debit_planned_minor',(dp+dr)::text,'debit_paid_minor',dp::text,'debit_required_minor',dr::text,'bank_planned_minor',(bp+br)::text,'bank_paid_minor',bp::text,'bank_required_minor',br::text,'total_planned_minor',(cp+cr+dp+dr+bp+br)::text,'projected_income_minor',s->>'effective_income_minor','projected_remaining_minor',s->>'remaining_minor','lines',lines);
 return s||jsonb_build_object('ux_version',9,'allocation',a,'legacy_schedules',legacy_rows,'payments',payments);
end$$;
revoke all on function public.salary_snapshot(date,jsonb) from public,anon;
grant execute on function public.salary_snapshot(date,jsonb) to authenticated;

alter function public.export_finance() rename to export_finance_v8;
revoke all on function public.export_finance_v8() from public,anon,authenticated;
create function public.export_finance() returns jsonb language plpgsql stable security definer set search_path='' as $$begin return jsonb_set(public.export_finance_v8(),'{schema_version}','9');end$$;
revoke all on function public.export_finance() from public,anon;
grant execute on function public.export_finance() to authenticated;
alter function public.data_command(uuid,text,jsonb) rename to data_command_v8;
revoke all on function public.data_command_v8(uuid,text,jsonb) from public,anon,authenticated;
create function public.data_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare payload jsonb;converted text;
begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_action='restore' then
  if p_data->>'payload_text' is null or octet_length(p_data->>'payload_text')>20000000 or encode(sha256(convert_to(p_data->>'payload_text','UTF8')),'hex') is distinct from p_data->>'sha256' then raise exception 'Invalid backup checksum or size';end if;
  payload:=(p_data->>'payload_text')::jsonb;
  if payload->>'schema_version'='9' then converted:=jsonb_set(payload,'{schema_version}','8')::text;p_data:=jsonb_build_object('payload_text',converted,'sha256',encode(sha256(convert_to(converted,'UTF8')),'hex'));end if;
 end if;
 return public.data_command_v8(p_key,p_action,p_data);
end$$;
revoke all on function public.data_command(uuid,text,jsonb) from public,anon;
grant execute on function public.data_command(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';

-- END ORIGINAL MIGRATION 009.
DO $verification$
declare item record;
begin
 for item in select * from (-- Read-only administrator checks after 009. No private financial rows returned.
select 'allocation_columns_present' check_name,(select count(*)=5 from information_schema.columns where table_schema='public' and (table_name,column_name) in(('salary_rules','payment_channel'),('salary_rules','cash_share_minor'),('salary_wishlist','payment_channel'),('salary_wishlist','cash_share_minor'),('salary_payments','payment_channel'))) passed
union all select 'internal_v8_helpers_private',not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in('salary_command_v8','salary_snapshot_v8','salary_occurrences_v8','data_command_v8','export_finance_v8','obligation_command_v8') and (has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('anon',p.oid,'EXECUTE')))
union all select 'allocation_api_installed',position('cash_required_minor' in pg_get_functiondef('public.salary_snapshot(date,jsonb)'::regprocedure))>0 and position('pay_split' in pg_get_functiondef('public.salary_command(uuid,text,jsonb)'::regprocedure))>0 and position('''9''' in pg_get_functiondef('public.export_finance()'::regprocedure))>0
union all select 'withdrawal_is_transfer',position('''transfer''' in pg_get_functiondef('public.salary_command(uuid,text,jsonb)'::regprocedure))>0
union all select 'financial_rls_preserved',not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname in('salary_rules','salary_overrides','salary_payments','salary_wishlist','accounts','transactions','ledger_entries') and not c.relrowsecurity)
union all select 'journals_balance',not exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0)
order by check_name) checks loop
  if item.passed is distinct from true then raise exception 'Readiness failed: %. Transaction rolled back.',item.check_name;end if;
 end loop;
 if not exists(select 1 from pg_temp.my_money_009_preservation_guard g where
 g.users_hash=(select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u)
 and g.owners_hash=(select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.user_id)::text,'[]')) from public.authorized_users o)
 and g.transactions_hash=(select md5(coalesce(jsonb_agg(to_jsonb(t) order by t.id)::text,'[]')) from public.transactions t)
 and g.entries_hash=(select md5(coalesce(jsonb_agg(to_jsonb(e) order by e.id)::text,'[]')) from public.ledger_entries e)
 ) then raise exception 'Authentication, owner or confirmed journal changed; transaction rolled back';end if;
end $verification$;
COMMIT;
WITH readiness AS (-- Read-only administrator checks after 009. No private financial rows returned.
select 'allocation_columns_present' check_name,(select count(*)=5 from information_schema.columns where table_schema='public' and (table_name,column_name) in(('salary_rules','payment_channel'),('salary_rules','cash_share_minor'),('salary_wishlist','payment_channel'),('salary_wishlist','cash_share_minor'),('salary_payments','payment_channel'))) passed
union all select 'internal_v8_helpers_private',not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in('salary_command_v8','salary_snapshot_v8','salary_occurrences_v8','data_command_v8','export_finance_v8','obligation_command_v8') and (has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('anon',p.oid,'EXECUTE')))
union all select 'allocation_api_installed',position('cash_required_minor' in pg_get_functiondef('public.salary_snapshot(date,jsonb)'::regprocedure))>0 and position('pay_split' in pg_get_functiondef('public.salary_command(uuid,text,jsonb)'::regprocedure))>0 and position('''9''' in pg_get_functiondef('public.export_finance()'::regprocedure))>0
union all select 'withdrawal_is_transfer',position('''transfer''' in pg_get_functiondef('public.salary_command(uuid,text,jsonb)'::regprocedure))>0
union all select 'financial_rls_preserved',not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname in('salary_rules','salary_overrides','salary_payments','salary_wishlist','accounts','transactions','ledger_entries') and not c.relrowsecurity)
union all select 'journals_balance',not exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0)
order by check_name)
SELECT CASE WHEN bool_and(passed) THEN 'MIGRATION_009_COMMITTED' ELSE 'MIGRATION_009_INCOMPLETE' END AS result, bool_and(passed) AS allocation_ready FROM readiness;
