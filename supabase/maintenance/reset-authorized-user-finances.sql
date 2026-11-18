-- My Money: COMPLETE financial reset for the single existing authorized owner.
-- Explicitly approved: December 2026 is NOT preserved. Run this whole file once.
-- Close all My Money tabs / stop the local app first, so old open forms cannot post.
-- Supabase SQL Editor: use the postgres administrator role. Nothing needs editing.
-- Auth, authorized_users, permanent schema/functions/RLS and integrations remain.
BEGIN;
SET LOCAL lock_timeout = '15s';
SET LOCAL statement_timeout = '120s';

CREATE TEMP TABLE my_money_financial_reset_result (
  result text, financial_data_empty boolean, auth_preserved boolean,
  authorized_users_preserved boolean, other_users_preserved boolean,
  schema_and_security_preserved boolean, financial_tables_checked integer,
  deleted_financial_rows bigint
) ON COMMIT PRESERVE ROWS;

-- Only temporary verification helpers are created; no permanent function changes.
CREATE OR REPLACE FUNCTION pg_temp.my_money_schema_signature() RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
SELECT md5(jsonb_build_object(
 'functions', (SELECT jsonb_agg(jsonb_build_array(p.oid,p.proowner,p.proacl,pg_get_functiondef(p.oid)) ORDER BY p.oid)
   FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.prokind<>'a'),
 'relations', (SELECT jsonb_agg(jsonb_build_array(c.oid,c.relname,c.relkind,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity,c.reloptions,
   CASE WHEN c.relkind IN('v','m') THEN pg_get_viewdef(c.oid) END) ORDER BY c.oid)
   FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'),
 'columns', (SELECT jsonb_agg(jsonb_build_array(a.attrelid,a.attnum,a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attidentity,a.attgenerated,a.attacl,
   pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attrelid,a.attnum)
   FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
   WHERE n.nspname='public' AND a.attnum>0 AND NOT a.attisdropped),
 'constraints', (SELECT jsonb_agg(jsonb_build_array(c.oid,pg_get_constraintdef(c.oid)) ORDER BY c.oid)
   FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public'),
 'indexes', (SELECT jsonb_agg(jsonb_build_array(c.oid,pg_get_indexdef(c.oid)) ORDER BY c.oid)
   FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN('i','I')),
 'triggers', (SELECT jsonb_agg(jsonb_build_array(t.oid,t.tgenabled,pg_get_triggerdef(t.oid)) ORDER BY t.oid)
   FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'),
 'policies', (SELECT jsonb_agg(jsonb_build_array(p.polrelid,p.polname,p.polcmd,p.polroles,p.polpermissive,pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid)) ORDER BY p.polrelid,p.polname)
   FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid=p.polrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public')
)::text);
$$;

DO $reset$
DECLARE
  owner_id uuid;
  reset_table text;
  tables_to_clear text[] := ARRAY[
   'salary_payments','credit_applications','credit_dues','credit_events',
   'journal_reversals','obligation_payments','plan_events','salary_overrides',
   'financial_notes','salary_wishlist','salary_rules','payment_schedules','obligations','plan_items',
   'card_statements','credit_profiles','ledger_entries','transactions','accounts',
   'import_batches','salary_preferences','operation_requests'
  ];
  auth_before text;
  owners_before text;
  schema_before text;
  others_before jsonb := '{}';
  others_hash text;
  remaining bigint;
  removed bigint;
  total_removed bigint := 0;
BEGIN
  -- Identify the existing owner automatically. Never guess when ownership is ambiguous.
  IF (SELECT count(*) FROM public.authorized_users)<>1 THEN
    RAISE EXCEPTION 'Reset refused: expected exactly one existing authorized owner. Nothing deleted.';
  END IF;
  SELECT user_id INTO owner_id FROM public.authorized_users;
  IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=owner_id) THEN
    RAISE EXCEPTION 'Reset refused: authorized Auth user is missing. Nothing deleted.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(owner_id::text,0));

  -- Refuse an unfamiliar schema instead of missing data or touching integrations.
  IF to_regclass('public.financial_notes') IS NULL THEN tables_to_clear := array_remove(tables_to_clear,'financial_notes'); END IF;
  FOREACH reset_table IN ARRAY tables_to_clear LOOP
    IF to_regclass(format('public.%I',reset_table)) IS NULL OR NOT EXISTS(
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema='public' AND c.table_name=reset_table AND c.column_name='user_id'
    ) THEN RAISE EXCEPTION 'Reset refused: required owner table % is missing or unexpected.',reset_table; END IF;
    EXECUTE format('LOCK TABLE public.%I IN SHARE ROW EXCLUSIVE MODE',reset_table);
  END LOOP;
  IF EXISTS(SELECT 1 FROM information_schema.columns c JOIN information_schema.tables t
    ON t.table_schema=c.table_schema AND t.table_name=c.table_name
    WHERE c.table_schema='public' AND c.column_name='user_id' AND t.table_type='BASE TABLE'
    AND c.table_name<>'authorized_users' AND NOT(c.table_name=ANY(tables_to_clear))) THEN
    RAISE EXCEPTION 'Reset refused: unfamiliar user-owned table requires review. Nothing deleted.';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_constraint fk JOIN pg_class parent ON parent.oid=fk.confrelid
    JOIN pg_namespace n ON n.oid=parent.relnamespace WHERE fk.contype='f' AND n.nspname='public'
    AND parent.relname=ANY(tables_to_clear) AND fk.confdeltype NOT IN('a','r')) THEN
    RAISE EXCEPTION 'Reset refused: unexpected cascading foreign key requires review. Nothing deleted.';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
    AND c.relname=ANY(tables_to_clear) AND NOT t.tgisinternal AND (t.tgtype::integer & 8)<>0
    AND NOT(c.relname='ledger_entries' AND t.tgname='balanced_entries')) THEN
    RAISE EXCEPTION 'Reset refused: unexpected delete trigger requires review. Nothing deleted.';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.ledger_entries'::regclass
    AND tgname='balanced_entries' AND tgenabled='O') THEN
    RAISE EXCEPTION 'Reset refused: unexpected journal trigger state. Nothing deleted.';
  END IF;

  SELECT md5(coalesce(jsonb_agg(to_jsonb(u) ORDER BY u.id)::text,'[]')) INTO auth_before FROM auth.users u;
  SELECT md5(coalesce(jsonb_agg(to_jsonb(u) ORDER BY u.user_id)::text,'[]')) INTO owners_before FROM public.authorized_users u;
  schema_before := pg_temp.my_money_schema_signature();
  FOREACH reset_table IN ARRAY tables_to_clear LOOP
    EXECUTE format('SELECT md5(coalesce(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text)::text,''[]'')) FROM public.%I r WHERE r.user_id IS DISTINCT FROM $1',reset_table)
      INTO others_hash USING owner_id;
    others_before := others_before || jsonb_build_object(reset_table,others_hash);
  END LOOP;

  -- This trigger normally rejects deletion even of an entire balanced journal.
  -- Suspend ONLY this trigger, then restore its exact original enabled state.
  ALTER TABLE public.ledger_entries DISABLE TRIGGER balanced_entries;
  FOREACH reset_table IN ARRAY tables_to_clear LOOP
    EXECUTE format('DELETE FROM public.%I WHERE user_id=$1',reset_table) USING owner_id;
    GET DIAGNOSTICS removed = ROW_COUNT;
    total_removed := total_removed + removed;
  END LOOP;
  ALTER TABLE public.ledger_entries ENABLE TRIGGER balanced_entries;
  SET CONSTRAINTS ALL IMMEDIATE;

  -- Every table must be empty for this owner; every other user's rows must match.
  FOREACH reset_table IN ARRAY tables_to_clear LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE user_id=$1',reset_table) INTO remaining USING owner_id;
    IF remaining<>0 THEN RAISE EXCEPTION 'Reset verification failed: % is not empty. Rolling back.',reset_table; END IF;
    EXECUTE format('SELECT md5(coalesce(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text)::text,''[]'')) FROM public.%I r WHERE r.user_id IS DISTINCT FROM $1',reset_table)
      INTO others_hash USING owner_id;
    IF others_hash IS DISTINCT FROM others_before->>reset_table THEN
      RAISE EXCEPTION 'Reset verification failed: other user data changed in %. Rolling back.',reset_table;
    END IF;
  END LOOP;
  IF auth_before IS DISTINCT FROM (SELECT md5(coalesce(jsonb_agg(to_jsonb(u) ORDER BY u.id)::text,'[]')) FROM auth.users u)
    OR owners_before IS DISTINCT FROM (SELECT md5(coalesce(jsonb_agg(to_jsonb(u) ORDER BY u.user_id)::text,'[]')) FROM public.authorized_users u)
    OR schema_before IS DISTINCT FROM pg_temp.my_money_schema_signature() THEN
    RAISE EXCEPTION 'Reset verification failed: Auth, authorized users or schema/security changed. Rolling back.';
  END IF;
  INSERT INTO pg_temp.my_money_financial_reset_result VALUES(
    'FINANCIAL_RESET_COMMITTED',true,true,true,true,true,cardinality(tables_to_clear),total_removed
  );
END $reset$;
COMMIT;

-- Require this final row, not merely "Success. No rows returned".
SELECT * FROM pg_temp.my_money_financial_reset_result;
