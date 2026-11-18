-- DESTRUCTIVE, optional administrator procedure. Do NOT run until preview is reviewed,
-- a private pgAdmin backup has been restored successfully to a separate local test DB,
-- and the owner explicitly confirms this exact deletion preview. Never resets Auth.
BEGIN;
SELECT set_config('my_money.cleanup_preview_sha256','REPLACE_PREVIEW_SHA256',true);
SELECT set_config('my_money.cleanup_backup_verified','false',true);
SELECT set_config('my_money.cleanup_confirmation','NOT CONFIRMED',true);
DO $$begin
 if current_setting('my_money.cleanup_backup_verified')<>'true' or current_setting('my_money.cleanup_confirmation')<>'KEEP DECEMBER 2026' or length(current_setting('my_money.cleanup_preview_sha256'))<>64 then raise exception 'STOP: reviewed preview, independently verified backup and explicit confirmation are required';end if;
end$$;
-- Shared READ-ONLY planning fragment. Only temporary tables are written.
-- No credentials or IDs need editing. Existing single authorized owner only.
do $$begin
 if (select count(*) from public.authorized_users)<>1 then raise exception 'Expected one existing authorized owner';end if;
 if to_regprocedure('public.salary_command_v8(uuid,text,jsonb)') is null then raise exception 'Complete migration 009 before this procedure';end if;
end$$;
create temp table mm_cleanup_owner on commit drop as select user_id from public.authorized_users;
select set_config('request.jwt.claim.sub',(select user_id::text from mm_cleanup_owner),true);
select pg_advisory_xact_lock(hashtextextended((select user_id::text from mm_cleanup_owner),0));
create temp table mm_cleanup_backup on commit drop as select public.export_finance() payload;
create temp table mm_cleanup_keep(table_name text,id uuid,reason text,primary key(table_name,id)) on commit drop;
create or replace function pg_temp.mm_keep(n text,ids uuid[],why text) returns void language sql as $$insert into mm_cleanup_keep select n,unnest(ids),why on conflict do nothing$$;
select pg_temp.mm_keep('salary_rules',array(select id from public.salary_rules where user_id=(select user_id from mm_cleanup_owner) and effective_from<='2026-12-01' and (effective_to is null or effective_to>='2026-12-01')),'Applies to December; includes earlier recurring definitions');
select pg_temp.mm_keep('salary_rules',array(select id from public.salary_rules where user_id=(select user_id from mm_cleanup_owner) and effective_from>'2026-12-01' and series_id in(select series_id from public.salary_rules where id in(select id from mm_cleanup_keep where table_name='salary_rules'))),'Future version of a December recurrence');
select pg_temp.mm_keep('salary_payments',array(select id from public.salary_payments where user_id=(select user_id from mm_cleanup_owner) and month='2026-12-01'),'December confirmation');
select pg_temp.mm_keep('plan_items',array(select id from public.plan_items where user_id=(select user_id from mm_cleanup_owner) and month='2026-12-01'),'December legacy plan');
select pg_temp.mm_keep('payment_schedules',array(select id from public.payment_schedules where user_id=(select user_id from mm_cleanup_owner) and due_date>='2026-12-01' and due_date<'2027-01-01'),'December obligation due');
select pg_temp.mm_keep('credit_dues',array(select id from public.credit_dues where user_id=(select user_id from mm_cleanup_owner) and due_date>='2026-12-01' and due_date<'2027-01-01'),'December card due, even if purchase predates December');
select pg_temp.mm_keep('credit_events',array(select id from public.credit_events where user_id=(select user_id from mm_cleanup_owner) and event_date>='2026-12-01' and event_date<'2027-01-01'),'December card financial date');
select pg_temp.mm_keep('transactions',array(select id from public.transactions where user_id=(select user_id from mm_cleanup_owner) and (created_at at time zone 'Africa/Cairo')::date>='2026-12-01' and (created_at at time zone 'Africa/Cairo')::date<'2027-01-01'),'December confirmed financial movement; planner receipts also preserved by target month');
select pg_temp.mm_keep('salary_wishlist',array(select id from public.salary_wishlist where user_id=(select user_id from mm_cleanup_owner) and (approved_month is null or approved_month='2026-12-01')),'December wishes and ambiguous undated wishes retained for review');
select pg_temp.mm_keep('accounts',array(select id from public.accounts where user_id=(select user_id from mm_cleanup_owner) and kind in('income','expense','equity')),'System ledger account');
select pg_temp.mm_keep('import_batches',array(select id from public.import_batches where user_id=(select user_id from mm_cleanup_owner) and exists(select 1 from jsonb_array_elements(rows) r where r->>'month'='2026-12-01')),'Import review containing December targets');
-- Directional dependencies: preserving a cash account does NOT preserve every unrelated expense.
do $$declare before_count bigint;fk record;join_sql text;begin
 loop
 select count(*) into before_count from mm_cleanup_keep;
 for fk in select c.*,child.relname child_name,parent.relname parent_name from pg_constraint c join pg_class child on child.oid=c.conrelid join pg_class parent on parent.oid=c.confrelid join pg_namespace n on n.oid=child.relnamespace join pg_namespace pn on pn.oid=parent.relnamespace where c.contype='f' and n.nspname='public' and pn.nspname='public' and exists(select 1 from pg_attribute a where a.attrelid=c.conrelid and a.attname='id' and not a.attisdropped) and exists(select 1 from pg_attribute a where a.attrelid=c.confrelid and a.attname='id' and not a.attisdropped) loop
  select string_agg(format('ch.%I=pa.%I',ca.attname,pa.attname),' and ' order by z.ord) into join_sql from unnest(fk.conkey,fk.confkey) with ordinality z(ca,pa,ord) join pg_attribute ca on ca.attrelid=fk.conrelid and ca.attnum=z.ca join pg_attribute pa on pa.attrelid=fk.confrelid and pa.attnum=z.pa;
  execute format('insert into mm_cleanup_keep select %L,pa.id,%L from public.%I ch join mm_cleanup_keep k on k.table_name=%L and k.id=ch.id join public.%I pa on %s on conflict do nothing',fk.parent_name,'Required by retained '||fk.child_name,fk.child_name,fk.child_name,fk.parent_name,join_sql);
 end loop;
 -- Contract origination and later principal adjustments are linked through the ledger,
 -- not necessarily through a payment row or the generic opening-transaction kind.
 perform pg_temp.mm_keep('transactions',array(select distinct e.transaction_id from public.ledger_entries e join public.obligations o on o.ledger_account_id=e.account_id join mm_cleanup_keep k on k.table_name='obligations' and k.id=o.id where o.user_id=(select user_id from mm_cleanup_owner)),'Original principal and complete retained contract ledger');
 perform pg_temp.mm_keep('transactions',array(select distinct e.transaction_id from public.ledger_entries e join public.accounts ac on ac.id=e.account_id join mm_cleanup_keep k on k.table_name='accounts' and k.id=ac.id where ac.user_id=(select user_id from mm_cleanup_owner) and ac.kind='credit_card'),'Complete retained card ledger, including entries predating credit events');
 -- Legacy funded envelopes reserve a shared cash pool without an account FK.
 -- Preserve its money locations conservatively instead of inventing an allocation.
 if exists(select 1 from public.plan_balances pb join mm_cleanup_keep k on k.table_name='plan_items' and k.id=pb.id where pb.user_id=(select user_id from mm_cleanup_owner) and pb.mode='funded' and pb.reserved_minor::numeric>0) then
  perform pg_temp.mm_keep('accounts',array(select id from public.accounts where user_id=(select user_id from mm_cleanup_owner) and kind in('cash','bank')),'Shared cash pool required by retained funded envelope; review ambiguous locations');
 end if;
 perform pg_temp.mm_keep('ledger_entries',array(select id from public.ledger_entries where transaction_id in(select id from mm_cleanup_keep where table_name='transactions')),'Complete balanced journal');
 perform pg_temp.mm_keep('transactions',array(select id from public.transactions where user_id=(select user_id from mm_cleanup_owner) and kind='opening' and (source_id in(select id from mm_cleanup_keep where table_name='accounts') or destination_id in(select id from mm_cleanup_keep where table_name='accounts'))),'Opening balance required by retained money location');
 perform pg_temp.mm_keep('transactions',array(select x from public.journal_reversals j cross join lateral unnest(array[j.original_id,j.reversal_id]) x where j.original_id in(select id from mm_cleanup_keep where table_name='transactions') or j.reversal_id in(select id from mm_cleanup_keep where table_name='transactions')),'Both sides of a retained reversal');
 perform pg_temp.mm_keep('credit_events',array(select id from public.credit_events where card_id in(select id from mm_cleanup_keep where table_name='accounts')),'Complete retained card history required for liability and allocation integrity');
 perform pg_temp.mm_keep('credit_dues',array(select id from public.credit_dues where event_id in(select id from mm_cleanup_keep where table_name='credit_events')),'Retained card schedule');
 perform pg_temp.mm_keep('credit_applications',array(select id from public.credit_applications where event_id in(select id from mm_cleanup_keep where table_name='credit_events') or due_id in(select id from mm_cleanup_keep where table_name='credit_dues')),'Retained card payment/refund allocation');
 perform pg_temp.mm_keep('card_statements',array(select id from public.card_statements where account_id in(select id from mm_cleanup_keep where table_name='accounts')),'Retained card statements');
 perform pg_temp.mm_keep('payment_schedules',array(select id from public.payment_schedules where obligation_id in(select id from mm_cleanup_keep where table_name='obligations')),'Complete retained contract schedule');
 perform pg_temp.mm_keep('obligation_payments',array(select id from public.obligation_payments where schedule_id in(select id from mm_cleanup_keep where table_name='payment_schedules')),'Retained contract payments');
 perform pg_temp.mm_keep('plan_events',array(select id from public.plan_events where item_id in(select id from mm_cleanup_keep where table_name='plan_items')),'Retained envelope/payment state');
 perform pg_temp.mm_keep('salary_payments',array(select id from public.salary_payments where user_id=(select user_id from mm_cleanup_owner) and (transaction_id in(select id from mm_cleanup_keep where table_name='transactions') or card_event_id in(select id from mm_cleanup_keep where table_name='credit_events'))),'Confirmation linked to retained financial history');
 -- Retained historical receipts need their recurrence identities even outside December.
 perform pg_temp.mm_keep('salary_rules',array(select id from public.salary_rules where user_id=(select user_id from mm_cleanup_owner) and series_id in(select approved_series_id from public.salary_wishlist where id in(select id from mm_cleanup_keep where table_name='salary_wishlist'))),'Definition required by retained approved wish');
 perform pg_temp.mm_keep('salary_rules',array(select id from public.salary_rules where user_id=(select user_id from mm_cleanup_owner) and series_id in(select series_id from public.salary_payments where id in(select id from mm_cleanup_keep where table_name='salary_payments'))),'Rule identity required by retained confirmation');
 exit when (select count(*) from mm_cleanup_keep)=before_count;
 end loop;
end$$;
create temp table mm_cleanup_rows on commit drop as
select b.key table_name,r.value row_data,case b.key when 'salary_preferences' then true when 'operation_requests' then true when 'credit_profiles' then exists(select 1 from mm_cleanup_keep k where k.table_name='accounts' and k.id=(r.value->>'card_id')::uuid) when 'journal_reversals' then exists(select 1 from mm_cleanup_keep k where k.table_name='transactions' and k.id=(r.value->>'original_id')::uuid) when 'salary_overrides' then exists(select 1 from public.salary_rules sr join mm_cleanup_keep k on k.table_name='salary_rules' and k.id=sr.id where sr.series_id=(r.value->>'series_id')::uuid and sr.user_id=(select user_id from mm_cleanup_owner)) else exists(select 1 from mm_cleanup_keep k where k.table_name=b.key and k.id=(r.value->>'id')::uuid) end keep
from mm_cleanup_backup backup cross join lateral jsonb_each(backup.payload->'tables') b cross join lateral jsonb_array_elements(b.value) r;
create temp table mm_cleanup_fingerprint on commit drop as select encode(sha256(convert_to(jsonb_build_object('scope','December 2026','plan_version',1,'data',payload-'generated_at','decisions',(select jsonb_agg(jsonb_build_object('table',table_name,'keep',keep,'row',row_data) order by table_name,row_data::text) from mm_cleanup_rows))::text,'UTF8')),'hex') preview_sha256 from mm_cleanup_backup;

DO $$begin if (select preview_sha256 from mm_cleanup_fingerprint)<>current_setting('my_money.cleanup_preview_sha256') then raise exception 'Data changed since preview; regenerate and review it. Nothing deleted.';end if;end$$;
CREATE TEMP TABLE mm_auth_guard ON COMMIT DROP AS SELECT (select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u) users_hash,(select md5(jsonb_agg(to_jsonb(o) order by o.user_id)::text) from public.authorized_users o) owner_hash;
-- Administrative removal of complete obsolete journals. The ordinary journal deletion
-- trigger rejects even complete deleted journals; suspend ONLY that trigger within
-- this transaction, then re-enable and independently validate every retained journal.
DO $$begin if not exists(select 1 from pg_trigger where tgrelid='public.ledger_entries'::regclass and tgname='balanced_entries' and tgenabled='O') then raise exception 'Unexpected journal trigger state';end if;end$$;
ALTER TABLE public.ledger_entries DISABLE TRIGGER balanced_entries;
DO $cleanup$declare name text;key_field text;begin
 foreach name in array array['salary_payments','credit_applications','credit_dues','credit_events','journal_reversals','obligation_payments','plan_events','salary_overrides','salary_rules','salary_wishlist','payment_schedules','obligations','plan_items','card_statements','credit_profiles','ledger_entries','transactions','accounts','import_batches'] loop
  key_field:=case name when 'credit_profiles' then 'card_id' when 'journal_reversals' then 'original_id' else 'id' end;
  if name='salary_overrides' then
   delete from public.salary_overrides so where so.user_id=(select user_id from mm_cleanup_owner) and exists(select 1 from mm_cleanup_rows r where r.table_name='salary_overrides' and not r.keep and r.row_data->>'series_id'=so.series_id::text and r.row_data->>'month'=so.month::text);
  else
   execute format('delete from public.%I t where t.user_id=(select user_id from mm_cleanup_owner) and exists(select 1 from mm_cleanup_rows r where r.table_name=%L and not r.keep and r.row_data->>%L=t.%I::text)',name,name,key_field,key_field);
  end if;
 end loop;
end $cleanup$;
ALTER TABLE public.ledger_entries ENABLE TRIGGER balanced_entries;
DO $verify$declare r record;found_row boolean;begin
 if not exists(select 1 from mm_auth_guard g where g.users_hash=(select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u) and g.owner_hash=(select md5(jsonb_agg(to_jsonb(o) order by o.user_id)::text) from public.authorized_users o)) then raise exception 'Auth/owner changed; rollback';end if;
 for r in select * from mm_cleanup_rows where keep loop
  execute format('select exists(select 1 from public.%I t where to_jsonb(t)=$1)',r.table_name) into found_row using r.row_data;
  if not found_row then raise exception 'Preserved record changed in %; rollback',r.table_name;end if;
 end loop;
 perform public.assert_financial_integrity((select user_id from mm_cleanup_owner));
 if exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0) then raise exception 'Unbalanced retained journals; rollback';end if;
end $verify$;
SET CONSTRAINTS ALL IMMEDIATE;
SELECT table_name,count(*) FILTER(WHERE keep) preserved,count(*) FILTER(WHERE NOT keep) deleted FROM mm_cleanup_rows GROUP BY table_name ORDER BY table_name;
COMMIT;
SELECT 'DECEMBER_CLEANUP_COMMITTED' result;
