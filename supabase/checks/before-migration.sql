-- Read-only. Run in the NEW project's Supabase SQL Editor as postgres.
-- All booleans must be true. This does not create users or financial records.
select
 current_setting('server_version_num')::integer >= 150000 as postgres_15_or_newer,
 to_regclass('auth.users') is not null as supabase_auth_present,
 to_regprocedure('auth.uid()') is not null as auth_uid_present,
 exists(select 1 from pg_roles where rolname='anon') as anon_role_present,
 exists(select 1 from pg_roles where rolname='authenticated') as authenticated_role_present,
 has_schema_privilege(current_user,'public','CREATE') as can_create_schema_objects,
 not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('authorized_users','accounts','transactions','ledger_entries','account_balances'))
 and to_regprocedure('public.is_owner()') is null
 and to_regprocedure('public.check_balanced()') is null
 and to_regprocedure('public.post_transaction(uuid,text,bigint,uuid,uuid,text,text,text)') is null as foundation_names_available;
