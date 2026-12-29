-- Existing project's SQL Editor, postgres role. No persistent writes or private rows.
-- First abandon any uncommitted/truncated migration in this editor connection.
-- A "no transaction in progress" warning is harmless.
ROLLBACK;

with objects(kind, name, present) as (
 select 'table', n, to_regclass('public.' || n) is not null
 from unnest(array[
  'salary_rules','salary_overrides','salary_preferences','credit_profiles',
  'credit_events','credit_dues','credit_applications','salary_payments',
  'journal_reversals','salary_wishlist'
 ]) n
 union all
 select 'view', n, to_regclass('public.' || n) is not null
 from unnest(array['credit_due_state','credit_profile_state']) n
 union all
 select 'function', n, to_regprocedure('public.' || n) is not null
 from unnest(array[
  'billing_date(date,integer,integer,integer)',
  'reverse_journal(uuid,uuid)',
  'salary_occurrences(date)',
  'make_credit_schedule(uuid,bigint,integer,date,integer)',
  'credit_mutate(uuid,text,jsonb)',
  'salary_command(uuid,text,jsonb)',
  'salary_snapshot(date,jsonb)',
  'sync_salary_legacy(uuid)',
  'plan_into_salary()',
  'plan_command_legacy(uuid,text,jsonb)',
  'obligation_command_legacy(uuid,text,jsonb)'
 ]) n
 union all
 select 'trigger', 'salary_legacy_insert', exists(
  select 1 from pg_trigger
  where tgrelid=to_regclass('public.plan_items')
    and tgname='salary_legacy_insert' and not tgisinternal
 )
)
select kind as object_type, name as object_name, present
from objects
order by kind, name;
