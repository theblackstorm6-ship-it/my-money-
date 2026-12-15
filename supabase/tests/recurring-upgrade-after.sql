-- Only the new nullable category column may differ; all existing rows/Auth stay intact.
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
DO $$DECLARE current_tables jsonb;old_tables jsonb;old_auth jsonb;BEGIN
 SELECT tables,auth_users INTO old_tables,old_auth FROM credit_upgrade_test.before_recurring;
 current_tables:=public.export_finance()->'tables';
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(current_tables->'salary_rules') WHERE value->'category'<>'null'::jsonb) THEN RAISE EXCEPTION '013 assigned an unrequested category';END IF;
 current_tables:=jsonb_set(current_tables,'{salary_rules}',(SELECT coalesce(jsonb_agg(value-'category'),'[]') FROM jsonb_array_elements(current_tables->'salary_rules')));
 IF current_tables<>old_tables THEN RAISE EXCEPTION '013 changed pre-existing financial data';END IF;
 IF (SELECT jsonb_agg(to_jsonb(u)) FROM auth.users u)<>old_auth THEN RAISE EXCEPTION '013 changed Auth';END IF;
 RAISE NOTICE 'PASS: 013 preserves all existing financial rows, notes and Auth users';
END$$;

-- Editing an existing pre-013 series must not leak its new category into an old paid snapshot.
DO $$DECLARE sid uuid;mo date:=date_trunc('month',now() AT TIME ZONE 'Africa/Cairo')::date;data jsonb;preview jsonb;old_payments jsonb;paid_item jsonb;BEGIN
 SELECT series_id INTO sid FROM public.salary_rules WHERE user_id=auth.uid() AND title='Pre-013 paid recurring' LIMIT 1;
 SELECT jsonb_agg(to_jsonb(receipt)) INTO old_payments FROM public.salary_payments receipt WHERE user_id=auth.uid();
 data:=jsonb_build_object('series_id',sid,'month',mo,'scope','forward','category','home','amount_minor',20000);
 preview:=public.recurring_edit_preview(data);
 PERFORM public.recurring_edit_command(gen_random_uuid(),'edit',data||jsonb_build_object('expected',preview->>'token'));
 SELECT value INTO paid_item FROM jsonb_array_elements(public.salary_occurrences((mo+interval '1 month')::date)) WHERE value->>'series_id'=sid::text;
 IF paid_item->>'category' IS NOT NULL OR paid_item->>'planned_minor'<>'10000' THEN RAISE EXCEPTION 'Pre-013 confirmed month was rewritten';END IF;
 IF (SELECT jsonb_agg(to_jsonb(receipt)) FROM public.salary_payments receipt WHERE user_id=auth.uid()) IS DISTINCT FROM old_payments THEN RAISE EXCEPTION 'Pre-013 payment snapshots changed';END IF;
 RAISE NOTICE 'PASS: old paid snapshots keep their null category and original values after scoped editing';
END$$;
