-- Phase 5: reviewed imports, append-only backups and durable request resolution.
create table public.import_batches (
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),
 source_url text not null check(length(source_url)<=500),rows jsonb not null,
 state text not null default 'reviewed' check(state in('reviewed','applied')),
 created_at timestamptz not null default now(),applied_at timestamptz
);
alter table public.import_batches enable row level security;
create policy own_imports on public.import_batches for select to authenticated using(user_id=auth.uid() and public.is_owner());
revoke all on public.import_batches from anon,authenticated;
grant select on public.import_batches to authenticated;

create function public.export_finance() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();name text;records jsonb;tables jsonb:='{}';
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 foreach name in array array['accounts','transactions','ledger_entries','plan_items','plan_events','obligations','payment_schedules','obligation_payments','card_statements','operation_requests','import_batches'] loop
  execute format('select coalesce(jsonb_agg(to_jsonb(r)),''[]''::jsonb) from public.%I r where user_id=$1',name) into records using uid;
  tables:=tables||jsonb_build_object(name,records);
 end loop;
 return jsonb_build_object('schema_version',5,'user_id',uid,'generated_at',now(),'tables',tables);
end$$;
revoke all on function public.export_finance() from public,anon;
grant execute on function public.export_finance() to authenticated;

create function public.data_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();req jsonb;old public.operation_requests%rowtype;result jsonb;batch public.import_batches%rowtype;id uuid;r jsonb;name text;backup jsonb;records jsonb;bad bigint;conflicts bigint;added bigint:=0;skipped bigint:=0;existing public.plan_items%rowtype;key text;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_key is null or p_data is null then raise exception 'Invalid request';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 req:=case when p_action='restore' then jsonb_build_array('data','restore',p_data->>'sha256') else jsonb_build_array('data',p_action,p_data) end;
 select * into old from public.operation_requests where user_id=uid and operation_requests.key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 if p_action='stage_import' then
  if p_data->>'currency' is distinct from 'EGP' or jsonb_typeof(p_data->'rows') is distinct from 'array' or jsonb_array_length(p_data->'rows') not between 1 and 500 then raise exception 'Invalid reviewed import';end if;
  if (select count(distinct (x->>'source_id',x->>'month'))<>count(*) from jsonb_array_elements(p_data->'rows')x) then raise exception 'Duplicate source rows';end if;
  for r in select * from jsonb_array_elements(p_data->'rows') loop
   if r->>'reviewed' is distinct from 'true' or length(trim(coalesce(r->>'title',''))) not between 1 and 120 or length(coalesce(r->>'source_id','')) not between 1 and 200
    or (r->>'amount_minor') is null or (r->>'amount_minor')::bigint not between 1 and 1000000000000
    or r->>'kind' is null or r->>'mode' is null or r->>'priority' is null or (r->>'kind') not in('requirement','purchase','income') or (r->>'mode') not in('direct','tracked','funded')
    or (r->>'month')::date is null or extract(day from (r->>'month')::date)<>1 or (r->>'due_date')::date is null
    or (r->>'priority')::int not between 1 and 3 or r->>'kind'='income' and r->>'mode'<>'direct' then raise exception 'Invalid import row';end if;
  end loop;
  insert into public.import_batches(user_id,source_url,rows) values(uid,p_data->>'source_url',p_data->'rows') returning import_batches.id into id;result:=jsonb_build_object('id',id);
 elsif p_action='apply_import' then
  select * into batch from public.import_batches where import_batches.id=(p_data->>'id')::uuid and user_id=uid for update;
  if not found then raise exception 'Import unavailable';end if;
  if batch.state='applied' then result:=jsonb_build_object('id',batch.id,'already_applied',true);
  else
   for r in select * from jsonb_array_elements(batch.rows) loop
    key:='notion:'||(r->>'source_id')||':'||(r->>'month');
    select * into existing from public.plan_items where user_id=uid and source_key=key;
    if found then
     if existing.title<>trim(r->>'title') or existing.amount_minor<>(r->>'amount_minor')::bigint or existing.mode<>r->>'mode' or existing.kind<>r->>'kind' or existing.due_date<>(r->>'due_date')::date or existing.priority<>(r->>'priority')::int or existing.recurring<>coalesce((r->>'recurring')::boolean,false) then raise exception 'Source already imported with a different mapping; review conflict';end if;
     skipped:=skipped+1;
    else
     perform public.plan_command(gen_random_uuid(),'create',r||jsonb_build_object('source_key',key));added:=added+1;
    end if;
   end loop;
   update public.import_batches set state='applied',applied_at=now() where import_batches.id=batch.id;result:=jsonb_build_object('id',batch.id,'added',added,'skipped',skipped);
  end if;
 elsif p_action='restore' then
  if p_data->>'payload_text' is null or octet_length(p_data->>'payload_text')>20000000 or encode(sha256(convert_to(p_data->>'payload_text','UTF8')),'hex') is distinct from p_data->>'sha256' then raise exception 'Invalid backup checksum or size';end if;
  backup:=(p_data->>'payload_text')::jsonb;
  if backup->>'schema_version' is distinct from '5' or backup->>'user_id' is distinct from uid::text then raise exception 'Backup version or owner mismatch';end if;
  foreach name in array array['accounts','transactions','ledger_entries','plan_items','plan_events','obligations','payment_schedules','obligation_payments','card_statements','operation_requests','import_batches'] loop
   records:=backup->'tables'->name;
   if jsonb_typeof(records) is distinct from 'array' then raise exception 'Missing backup table';end if;
   execute format('select count(*) from jsonb_populate_recordset(null::public.%I,$1) r where user_id is distinct from $2',name) into bad using records,uid;
   if bad<>0 then raise exception 'Backup ownership mismatch';end if;
   execute format('select count(*) from public.%I e join jsonb_populate_recordset(null::public.%I,$1) r on %s where to_jsonb(e)<>to_jsonb(r)',name,name,case when name='operation_requests' then 'e.key=r.key and e.user_id=r.user_id' else 'e.id=r.id' end) into conflicts using records;
   if conflicts<>0 then raise exception 'Restore conflicts with existing records; nothing overwritten';end if;
   execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I,$1) on conflict do nothing',name,name) using records;
  end loop;
  -- Validate whole restored snapshot and prevent partial/unbalanced historical journals.
  if exists(select 1 from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id where t.user_id=uid group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0) then raise exception 'Invalid backup journals';end if;
  if exists(select 1 from public.schedule_balances where user_id=uid and remaining_minor::numeric<0) or exists(select 1 from public.plan_balances where user_id=uid and paid_minor::numeric>amount_minor) then raise exception 'Backup overpayment';end if;
  perform public.assert_financial_integrity(uid);
  result:=jsonb_build_object('restored',true);
 else raise exception 'Unknown data action';end if;
 insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,req,result);return result;
end$$;
revoke all on function public.data_command(uuid,text,jsonb) from public,anon;
grant execute on function public.data_command(uuid,text,jsonb) to authenticated;

-- Persist only an opaque UUID in browser storage. Resolution serializes with all posting RPCs.
create function public.resolve_request(p_key uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();result jsonb;tid uuid;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_key is null then raise exception 'Invalid request';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select operation_requests.result into result from public.operation_requests where user_id=uid and key=p_key;
 if found then return case when result->>'status'='cancelled' then result else jsonb_build_object('status','confirmed','result',result) end;end if;
 select id into tid from public.transactions where user_id=uid and idempotency_key=p_key;
 if found then return jsonb_build_object('status','confirmed','transaction_id',tid);end if;
 insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,'["cancelled"]','{"status":"cancelled"}');
 return '{"status":"cancelled"}';
end$$;
revoke all on function public.resolve_request(uuid) from public,anon;
grant execute on function public.resolve_request(uuid) to authenticated;
create function public.prevent_cancelled_transaction() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(select 1 from public.operation_requests where user_id=new.user_id and key=new.idempotency_key and result->>'status'='cancelled') then raise exception 'Request cancelled before posting';end if;return new;
end$$;
revoke all on function public.prevent_cancelled_transaction() from public,anon,authenticated;
create trigger reject_cancelled_request before insert on public.transactions for each row execute function public.prevent_cancelled_transaction();

-- Restore must preserve both balanced journals and domain relationships, not just JSON shape.
create function public.assert_financial_integrity(p_uid uuid) returns void language plpgsql set search_path='' as $$
begin
 if exists(select 1 from public.transactions t where user_id=p_uid and (
  kind<>'opening' and amount_minor<=0
  or kind in('transfer','principal','purchase_credit','association','obligation_opening') and (source_id is null or destination_id is null or source_id=destination_id)
  or kind in('income','opening') and (source_id is not null or destination_id is null)
  or kind='expense' and (source_id is null or destination_id is not null))) then raise exception 'Invalid transaction shape';end if;
 if exists(select 1 from public.obligations o join public.accounts a on a.id=o.ledger_account_id where o.user_id=p_uid and a.kind<>case when o.kind in('debt','installment') then 'debt_liability' when o.kind='receivable' then 'receivable' else 'association_asset' end) then raise exception 'Invalid obligation account type';end if;
 if exists(select 1 from public.plan_balances where user_id=p_uid and (paid_minor::numeric>amount_minor or mode='funded' and (reserved_minor::numeric<0 or paid_minor::numeric+reserved_minor::numeric>amount_minor))) then raise exception 'Invalid envelope snapshot';end if;
 if exists(select 1 from public.plan_events e join public.plan_items p on p.id=e.item_id left join public.transactions t on t.id=e.transaction_id where e.user_id=p_uid and (
  e.action in('fund','release') and (p.mode<>'funded' or e.transaction_id is not null)
  or e.action='spend' and (p.kind='income' or t.id is null or t.kind<>'expense' or t.amount_minor<>e.amount_minor)
  or e.action='receive' and (p.kind<>'income' or t.id is null or t.kind<>'income' or t.amount_minor<>e.amount_minor))) then raise exception 'Invalid plan event snapshot';end if;
 if exists(select 1 from public.obligations o left join public.payment_schedules s on s.obligation_id=o.id where o.user_id=p_uid group by o.id having
  coalesce(sum(s.amount_minor) filter(where s.direction=case when o.kind='receivable' then 'receive' else 'pay' end),0)<>o.amount_minor
  or count(s.id) filter(where s.direction=case when o.kind='receivable' then 'receive' else 'pay' end)<>o.periods
  or o.kind='association' and (coalesce(sum(s.amount_minor) filter(where s.direction='receive'),0)<>o.amount_minor or count(s.id) filter(where s.direction='receive')<>1)
  or o.kind<>'association' and count(s.id)<>o.periods) then raise exception 'Invalid obligation schedule snapshot';end if;
 if exists(select 1 from public.obligation_payments p join public.payment_schedules s on s.id=p.schedule_id join public.obligations o on o.id=s.obligation_id join public.transactions t on t.id=p.transaction_id where p.user_id=p_uid and (p.amount_minor<>t.amount_minor or t.kind<>case when o.kind='association' then 'association' else 'principal' end or case when s.direction='pay' then t.destination_id is distinct from o.ledger_account_id else t.source_id is distinct from o.ledger_account_id end)) then raise exception 'Invalid principal payment snapshot';end if;
 if exists(select 1 from public.transactions t join public.ledger_entries e on e.transaction_id=t.id join public.accounts a on a.id=e.account_id where t.user_id=p_uid and (
  t.kind in('transfer','principal','purchase_credit','association','obligation_opening') and not (e.account_id=t.destination_id and e.amount_minor=t.amount_minor or e.account_id=t.source_id and e.amount_minor=-t.amount_minor)
  or t.kind='income' and not(e.account_id=t.destination_id and e.amount_minor=t.amount_minor or a.kind='income' and e.amount_minor=-t.amount_minor)
  or t.kind='expense' and not(e.account_id=t.source_id and e.amount_minor=-t.amount_minor or a.kind='expense' and e.amount_minor=t.amount_minor)
 )) then raise exception 'Journal metadata does not reconcile';end if;
 if exists(select 1 from public.operation_requests r join public.transactions t on t.user_id=r.user_id and t.idempotency_key=r.key where r.user_id=p_uid and r.result->>'status'='cancelled') then raise exception 'Cancelled journal in backup';end if;
end$$;
revoke all on function public.assert_financial_integrity(uuid) from public,anon,authenticated;

-- A credit card can legitimately carry a positive issuer credit after a refund/legacy transfer.
-- It is an asset in net worth, but it is not liquid cash for Safe to Spend.
alter function public.finance_report(date,integer,integer) rename to finance_report_base;
revoke all on function public.finance_report_base(date,integer,integer) from public,anon,authenticated;
create function public.finance_report(p_month date,p_horizon integer default 6,p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare report jsonb;credit numeric;
begin
 report:=public.finance_report_base(p_month,p_horizon,p_offset);
 select coalesce(sum(greatest(balance_minor::numeric,0)),0) into credit from public.account_balances where user_id=auth.uid() and kind='credit_card';
 return report||jsonb_build_object('card_credit_minor',credit::text,'net_worth_minor',((report->>'net_worth_minor')::numeric+credit)::text);
end$$;
revoke all on function public.finance_report(date,integer,integer) from public,anon;
grant execute on function public.finance_report(date,integer,integer) to authenticated;
