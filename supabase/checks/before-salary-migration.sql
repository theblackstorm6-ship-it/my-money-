-- Read-only administrator preflight for the EXISTING project before migration 006.
-- All six booleans must be true. This does not return private records or change data.
select
 current_setting('server_version_num')::integer>=150000 as postgres_version_ok,
 has_schema_privilege(current_user,'public','CREATE') as migration_permissions_ok,
 (select count(*)=1 from public.authorized_users)
 and (select count(*)=1 from public.authorized_users o join auth.users u on u.id=o.user_id where u.email_confirmed_at is not null) as existing_owner_ok,
 to_regprocedure('public.plan_command(uuid,text,jsonb)') is not null
 and to_regprocedure('public.obligation_command(uuid,text,jsonb)') is not null
 and to_regprocedure('public.assert_financial_integrity(uuid)') is not null as migration_prerequisites_present,
 not exists(select 1 from (values('salary_rules'),('salary_overrides'),('salary_preferences'),('credit_profiles'),('credit_events'),('credit_dues'),('credit_applications'),('salary_payments'),('journal_reversals'),('salary_wishlist'))n(name) where to_regclass('public.'||n.name) is not null)
 and to_regprocedure('public.salary_command(uuid,text,jsonb)') is null as migration_006_not_applied,
 not exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0) as existing_journals_balanced;
