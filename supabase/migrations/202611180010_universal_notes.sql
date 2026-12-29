-- Additive, transactional notes upgrade. No existing financial rows or Auth objects are removed.
begin;
set local lock_timeout='5s';
do $$begin
 if to_regprocedure('public.salary_command_v8(uuid,text,jsonb)') is null then raise exception 'Apply migration 009 first';end if;
 if to_regclass('public.financial_notes') is not null then raise exception 'Migration 010 is already installed; do not rerun';end if;
end$$;
create table public.financial_notes (
 user_id uuid not null references auth.users(id),
 entity text not null check(entity in('salary_rule','credit_event','wishlist','account','transaction','obligation','payment','legacy_payment','plan_item','schedule','buffer','statement')),
 target_id uuid not null,
 effective_from date not null default '0001-01-01',
 scope text not null default 'forward' check(scope in('month','forward')),
 notes text not null check(length(notes)<=4000),
 primary key(user_id,entity,target_id,effective_from,scope),
 check(entity='salary_rule' or effective_from='0001-01-01' and scope='forward'),
 check(extract(day from effective_from)=1)
);
alter table public.financial_notes enable row level security;
create policy own_notes on public.financial_notes for select to authenticated using(user_id=auth.uid() and public.is_owner());
revoke all on public.financial_notes from public,anon,authenticated;
grant select on public.financial_notes to authenticated;

-- Internal helpers are never callable from the client. Every target must belong to the caller.
create function public.note_target_owned(p_entity text,p_id uuid) returns boolean language plpgsql stable set search_path='' as $$
begin
 return case p_entity
 when 'salary_rule' then exists(select 1 from public.salary_rules where user_id=auth.uid() and series_id=p_id)
 when 'credit_event' then exists(select 1 from public.credit_events where user_id=auth.uid() and id=p_id)
 when 'wishlist' then exists(select 1 from public.salary_wishlist where user_id=auth.uid() and id=p_id)
 when 'account' then exists(select 1 from public.accounts where user_id=auth.uid() and id=p_id)
 when 'transaction' then exists(select 1 from public.transactions where user_id=auth.uid() and id=p_id)
 when 'obligation' then exists(select 1 from public.obligations where user_id=auth.uid() and id=p_id)
 when 'payment' then exists(select 1 from public.salary_payments where user_id=auth.uid() and id=p_id)
 when 'legacy_payment' then exists(select 1 from public.obligation_payments where user_id=auth.uid() and id=p_id)
 when 'plan_item' then exists(select 1 from public.plan_items where user_id=auth.uid() and id=p_id)
 when 'schedule' then exists(select 1 from public.payment_schedules where user_id=auth.uid() and id=p_id)
 when 'statement' then exists(select 1 from public.card_statements where user_id=auth.uid() and id=p_id)
 when 'buffer' then p_id=auth.uid() and exists(select 1 from public.salary_preferences where user_id=auth.uid())
 else false end;
end$$;
create function public.save_financial_note(p_entity text,p_id uuid,p_notes text,p_month date default '0001-01-01',p_scope text default 'forward') returns void language plpgsql set search_path='' as $$
begin
 if not public.is_owner() or not public.note_target_owned(p_entity,p_id) then raise exception 'Note target unavailable' using errcode='42501';end if;
 if p_notes is null or length(p_notes)>4000 or p_scope not in('month','forward') or p_scope is null or p_month is null or extract(day from p_month)<>1 then raise exception 'Invalid notes';end if;
 if p_entity<>'salary_rule' then p_month:='0001-01-01';p_scope:='forward';end if;
 -- A forward change supersedes future note overrides, never earlier historical notes.
 if p_scope='forward' then delete from public.financial_notes where user_id=auth.uid() and entity=p_entity and target_id=p_id and effective_from>=p_month;end if;
 insert into public.financial_notes(user_id,entity,target_id,effective_from,scope,notes) values(auth.uid(),p_entity,p_id,p_month,p_scope,p_notes)
 on conflict(user_id,entity,target_id,effective_from,scope) do update set notes=excluded.notes;
 if p_entity='payment' then
  insert into public.financial_notes(user_id,entity,target_id,effective_from,scope,notes)
  select auth.uid(),v.entity,v.id,'0001-01-01','forward',p_notes from public.salary_payments sp cross join lateral(values('transaction',sp.transaction_id),('credit_event',sp.card_event_id))v(entity,id)
  where sp.user_id=auth.uid() and sp.id=p_id and v.id is not null
  on conflict(user_id,entity,target_id,effective_from,scope) do update set notes=excluded.notes;
 elsif p_entity='credit_event' then
  insert into public.financial_notes(user_id,entity,target_id,effective_from,scope,notes)
  select auth.uid(),'transaction',ce.transaction_id,'0001-01-01','forward',p_notes from public.credit_events ce where ce.user_id=auth.uid() and ce.id=p_id and ce.transaction_id is not null
  on conflict(user_id,entity,target_id,effective_from,scope) do update set notes=excluded.notes;
 elsif p_entity='transaction' then
  insert into public.financial_notes(user_id,entity,target_id,effective_from,scope,notes)
  select auth.uid(),'payment',sp.id,'0001-01-01','forward',p_notes from public.salary_payments sp where sp.user_id=auth.uid() and sp.transaction_id=p_id
  on conflict(user_id,entity,target_id,effective_from,scope) do update set notes=excluded.notes;
  insert into public.financial_notes(user_id,entity,target_id,effective_from,scope,notes)
  select auth.uid(),'credit_event',ce.id,'0001-01-01','forward',p_notes from public.credit_events ce where ce.user_id=auth.uid() and ce.transaction_id=p_id
  on conflict(user_id,entity,target_id,effective_from,scope) do update set notes=excluded.notes;
 elsif p_entity='wishlist' then
  perform public.save_financial_note('salary_rule',w.approved_series_id,p_notes,w.approved_month,'month') from public.salary_wishlist w where w.user_id=auth.uid() and w.id=p_id and w.approved_series_id is not null;
 end if;
end$$;
revoke all on function public.note_target_owned(text,uuid),public.save_financial_note(text,uuid,text,date,text) from public,anon,authenticated;

alter function public.salary_command(uuid,text,jsonb) rename to salary_command_v9;
revoke all on function public.salary_command_v9(uuid,text,jsonb) from public,anon,authenticated;
create function public.salary_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();req jsonb;old public.operation_requests%rowtype;result jsonb;v_entity text;target uuid;previous_id uuid;memo text;mo date:='0001-01-01';sc text:='forward';part jsonb;receipt public.salary_payments%rowtype;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_key is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid request';end if;
 if p_data ? 'notes' and (jsonb_typeof(p_data->'notes') is distinct from 'string' or length(p_data->>'notes')>4000) then raise exception 'Invalid notes';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));req:=jsonb_build_array('salary',p_action,p_data);
 select * into old from public.operation_requests where user_id=uid and key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 if p_action='notes_set' then
  perform public.save_financial_note(p_data->>'entity',(p_data->>'target_id')::uuid,p_data->>'notes',coalesce((p_data->>'month')::date,'0001-01-01'),coalesce(p_data->>'scope','forward'));
  result:='{"saved":true}';
 else
  result:=public.salary_command_v9(gen_random_uuid(),p_action,p_data);
  if p_action in('item_create','item_edit') then v_entity:='salary_rule';target:=coalesce((result->>'series_id')::uuid,(p_data->>'series_id')::uuid);mo:=(p_data->>'month')::date;sc:=case when p_action='item_create' then 'forward' else coalesce(p_data->>'scope','month') end;
  elsif p_action in('wish_create','wish_edit','wish_approve') then v_entity:='wishlist';target:=coalesce((result->>'id')::uuid,(p_data->>'id')::uuid);
  elsif p_action='credit_configure' then v_entity:='account';target:=(result->>'id')::uuid;
  elsif p_action like 'credit_%' and p_action not in('credit_due_cancel','credit_plan_stop') then v_entity:='credit_event';target:=coalesce((result->>'id')::uuid,(p_data->>'event_id')::uuid);previous_id:=(p_data->>'event_id')::uuid;
  elsif p_action in('pay','payment_edit') then
   target:=(result->>'id')::uuid;
   if exists(select 1 from public.salary_payments where id=target and user_id=uid) then v_entity:='payment';
   else v_entity:='transaction';target:=(result->>'transaction_id')::uuid;end if;
   if p_action='payment_edit' then previous_id:=case when v_entity='payment' then (p_data->>'id')::uuid else (p_data->>'transaction_id')::uuid end;end if;
  elsif p_action in('withdrawal','journal_edit','legacy_pay') then v_entity:='transaction';target:=(result->>'transaction_id')::uuid;previous_id:=case when p_action='journal_edit' then (p_data->>'id')::uuid end;
  elsif p_action='legacy_contract_edit' then v_entity:='obligation';target:=(result->>'id')::uuid;previous_id:=(p_data->>'id')::uuid;
  elsif p_action='buffer' then v_entity:='buffer';target:=uid;
  end if;
  if p_data ? 'notes' then memo:=p_data->>'notes';
  elsif previous_id is not null then select n.notes into memo from public.financial_notes n where n.user_id=uid and n.entity=v_entity and n.target_id=previous_id order by n.effective_from desc limit 1;end if;
  if v_entity is not null and target is not null and memo is not null then
   perform public.save_financial_note(v_entity,target,memo,mo,sc);
   if v_entity='payment' then
    select * into receipt from public.salary_payments where id=target and user_id=uid;
    if receipt.transaction_id is not null then perform public.save_financial_note('transaction',receipt.transaction_id,memo);end if;
    if receipt.card_event_id is not null then perform public.save_financial_note('credit_event',receipt.card_event_id,memo);end if;
   end if;
  end if;
  if p_action='pay_split' and p_data ? 'notes' then
   for part in select value from jsonb_array_elements(result->'payments') loop
    perform public.save_financial_note('payment',(part->>'id')::uuid,p_data->>'notes');
    select * into receipt from public.salary_payments where id=(part->>'id')::uuid and user_id=uid;
    if receipt.transaction_id is not null then perform public.save_financial_note('transaction',receipt.transaction_id,p_data->>'notes');end if;
   end loop;
  end if;
  if p_action='credit_correct' and previous_id is not null and memo is not null then perform public.save_financial_note('credit_event',previous_id,memo);end if;
  if p_action='wish_approve' then
   select n.notes into memo from public.financial_notes n where n.user_id=uid and n.entity='wishlist' and n.target_id=target;
   if memo is not null then perform public.save_financial_note('salary_rule',(result->>'series_id')::uuid,memo,(p_data->>'month')::date);end if;
  end if;
 end if;
 insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,req,result);return result;
end$$;
revoke all on function public.salary_command(uuid,text,jsonb) from public,anon;
grant execute on function public.salary_command(uuid,text,jsonb) to authenticated;

-- Existing legacy forms keep their API; their optional note is committed with the operation.
alter function public.obligation_command(uuid,text,jsonb) rename to obligation_command_v9;
revoke all on function public.obligation_command_v9(uuid,text,jsonb) from public,anon,authenticated;
create function public.obligation_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb;begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 r:=public.obligation_command_v9(p_key,p_action,p_data);
 if p_data ? 'notes' then
  if jsonb_typeof(p_data->'notes') is distinct from 'string' then raise exception 'Invalid notes';end if;
  if p_action='create' then perform public.save_financial_note('obligation',(r->>'id')::uuid,p_data->>'notes');
  elsif p_action='statement' then perform public.save_financial_note('statement',(r->>'id')::uuid,p_data->>'notes');
  elsif r ? 'transaction_id' then perform public.save_financial_note('transaction',(r->>'transaction_id')::uuid,p_data->>'notes');end if;
 end if;return r;
end$$;
revoke all on function public.obligation_command(uuid,text,jsonb) from public,anon;
grant execute on function public.obligation_command(uuid,text,jsonb) to authenticated;

create function public.post_transaction_with_notes(p_key uuid,p_kind text,p_amount bigint,p_source uuid default null,p_destination uuid default null,p_description text default '',p_account_name text default null,p_account_kind text default null,p_notes text default '') returns uuid language plpgsql security definer set search_path='' as $$
declare tid uuid;req jsonb;old public.operation_requests%rowtype;
begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));req:=jsonb_build_array('post_with_notes',p_kind,p_amount,p_source,p_destination,p_description,p_account_name,p_account_kind,p_notes);
 select * into old from public.operation_requests where user_id=auth.uid() and key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return (old.result->>'transaction_id')::uuid;end if;
 tid:=public.post_transaction(gen_random_uuid(),p_kind,p_amount,p_source,p_destination,p_description,p_account_name,p_account_kind);
 perform public.save_financial_note('transaction',tid,p_notes);
 if p_kind='opening' then perform public.save_financial_note('account',(select coalesce(destination_id,source_id) from public.transactions where id=tid and user_id=auth.uid()),p_notes);end if;
 insert into public.operation_requests(user_id,key,request,result) values(auth.uid(),p_key,req,jsonb_build_object('transaction_id',tid));return tid;
end$$;
revoke all on function public.post_transaction_with_notes(uuid,text,bigint,uuid,uuid,text,text,text,text) from public,anon;
grant execute on function public.post_transaction_with_notes(uuid,text,bigint,uuid,uuid,text,text,text,text) to authenticated;

alter function public.salary_snapshot(date,jsonb) rename to salary_snapshot_v9;
revoke all on function public.salary_snapshot_v9(date,jsonb) from public,anon,authenticated;
create function public.salary_snapshot(p_month date,p_scenario jsonb default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 return public.salary_snapshot_v9(p_month,p_scenario)||jsonb_build_object('notes_version',10,'notes',coalesce((select jsonb_agg(to_jsonb(n)-'user_id') from public.financial_notes n where n.user_id=auth.uid()),'[]'::jsonb));
end$$;
revoke all on function public.salary_snapshot(date,jsonb) from public,anon;
grant execute on function public.salary_snapshot(date,jsonb) to authenticated;

alter function public.export_finance() rename to export_finance_v9;
revoke all on function public.export_finance_v9() from public,anon,authenticated;
create function public.export_finance() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare payload jsonb;begin
 payload:=public.export_finance_v9();
 return jsonb_set(jsonb_set(payload,'{schema_version}','10'),'{tables,financial_notes}',coalesce((select jsonb_agg(to_jsonb(n)) from public.financial_notes n where n.user_id=auth.uid()),'[]'));
end$$;
revoke all on function public.export_finance() from public,anon;
grant execute on function public.export_finance() to authenticated;

alter function public.data_command(uuid,text,jsonb) rename to data_command_v9;
revoke all on function public.data_command_v9(uuid,text,jsonb) from public,anon,authenticated;
create function public.data_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare payload jsonb;converted text;result jsonb;n public.financial_notes%rowtype;existing public.financial_notes%rowtype;old public.operation_requests%rowtype;req jsonb;
begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_action<>'restore' then return public.data_command_v9(p_key,p_action,p_data);end if;
 if p_data->>'payload_text' is null or octet_length(p_data->>'payload_text')>20000000 or encode(sha256(convert_to(p_data->>'payload_text','UTF8')),'hex') is distinct from p_data->>'sha256' then raise exception 'Invalid backup checksum or size';end if;
 payload:=(p_data->>'payload_text')::jsonb;
 if payload->>'schema_version'<>'10' then return public.data_command_v9(p_key,p_action,p_data);end if;
 if payload->>'user_id' is distinct from auth.uid()::text or jsonb_typeof(payload#>'{tables,financial_notes}') is distinct from 'array' then raise exception 'Invalid notes backup';end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));req:=jsonb_build_array('notes_restore',p_data->>'sha256');
 select * into old from public.operation_requests where user_id=auth.uid() and key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 converted:=jsonb_set(payload#-'{tables,financial_notes}','{schema_version}','9')::text;
 result:=public.data_command_v9(gen_random_uuid(),p_action,jsonb_build_object('payload_text',converted,'sha256',encode(sha256(convert_to(converted,'UTF8')),'hex')));
 for n in select * from jsonb_populate_recordset(null::public.financial_notes,payload#>'{tables,financial_notes}') loop
  if n.user_id is distinct from auth.uid() or not public.note_target_owned(n.entity,n.target_id) then raise exception 'Invalid note ownership or missing target';end if;
  select * into existing from public.financial_notes where user_id=n.user_id and entity=n.entity and target_id=n.target_id and effective_from=n.effective_from and scope=n.scope;
  if found then if existing.notes is distinct from n.notes then raise exception 'Notes restore conflict';end if;
  else insert into public.financial_notes select n.*;end if;
 end loop;
 insert into public.operation_requests(user_id,key,request,result) values(auth.uid(),p_key,req,result);return result;
end$$;
revoke all on function public.data_command(uuid,text,jsonb) from public,anon;
grant execute on function public.data_command(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
