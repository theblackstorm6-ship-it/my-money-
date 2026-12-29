-- Scoped recurring edits. Additive: no resets, journal rewrites or existing data conversion.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$BEGIN
 IF to_regprocedure('public.planner_clearing(text)') IS NULL THEN RAISE EXCEPTION 'Apply complete migration 012 first';END IF;
 IF to_regprocedure('public.recurring_edit_preview(jsonb)') IS NOT NULL THEN RAISE EXCEPTION 'Migration 013 already installed';END IF;
END$$;
ALTER TABLE public.salary_rules ADD COLUMN category text CHECK(category IS NULL OR length(category)<=80);

-- Preserve series identity even when its recurrence is explicitly turned off.
-- The existing owner-scoped operation audit survives backup/restore, so no new table is needed.
CREATE FUNCTION public.recurring_series_owned(p_series uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.salary_rules r WHERE r.user_id=auth.uid() AND r.series_id=p_series AND r.kind<>'income' AND (r.recurring OR EXISTS(SELECT 1 FROM public.operation_requests op WHERE op.user_id=auth.uid() AND op.request->>0='recurring_edit' AND op.result->>'series_id'=p_series::text)));
$$;
REVOKE ALL ON FUNCTION public.recurring_series_owned(uuid) FROM public,anon,authenticated;

-- A planning edit never changes past months, partially/fully paid months or completed plans.
CREATE FUNCTION public.recurring_protection(p_series uuid,p_month date) RETURNS text LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
 IF p_month<date_trunc('month',now() AT TIME ZONE 'Africa/Cairo')::date THEN RETURN 'history';END IF;
 IF EXISTS(SELECT 1 FROM public.salary_payments p LEFT JOIN public.journal_reversals j ON j.original_id=p.transaction_id LEFT JOIN public.credit_events c ON c.id=p.card_event_id WHERE p.user_id=auth.uid() AND p.series_id=p_series AND p.month=p_month AND NOT p.voided AND j.original_id IS NULL AND NOT coalesce(c.cancelled,false)) THEN RETURN 'paid';END IF;
 IF EXISTS(SELECT 1 FROM public.salary_rules r JOIN public.plan_items pi ON pi.id=r.legacy_plan_id WHERE r.user_id=auth.uid() AND r.series_id=p_series AND pi.month=p_month AND (pi.closed OR EXISTS(SELECT 1 FROM public.plan_events e LEFT JOIN public.journal_reversals j ON j.original_id=e.transaction_id WHERE e.item_id=pi.id AND e.action IN('spend','receive') AND j.original_id IS NULL))) THEN RETURN 'completed';END IF;
 IF EXISTS(SELECT 1 FROM public.salary_overrides o WHERE o.user_id=auth.uid() AND o.series_id=p_series AND o.month=p_month AND (coalesce((o.patch->>'cancelled')::boolean,false) OR coalesce((o.patch->>'skip')::boolean,false))) THEN RETURN 'cancelled';END IF;
 IF EXISTS(SELECT 1 FROM public.salary_rules r WHERE r.user_id=auth.uid() AND r.series_id=p_series AND r.stopped_from<=p_month) AND NOT EXISTS(SELECT 1 FROM public.salary_overrides o WHERE o.user_id=auth.uid() AND o.series_id=p_series AND o.month=p_month AND coalesce((o.patch->>'allow_stopped_occurrence')::boolean,false)) THEN RETURN 'stopped';END IF;
 RETURN NULL;
END$$;
REVOKE ALL ON FUNCTION public.recurring_protection(uuid,date) FROM public,anon,authenticated;
CREATE FUNCTION public.recurring_note(p_series uuid,p_month date) RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce((SELECT notes FROM public.financial_notes WHERE user_id=auth.uid() AND entity='salary_rule' AND target_id=p_series AND (scope='month' AND effective_from=p_month OR scope='forward' AND effective_from<=p_month) ORDER BY effective_from DESC,(scope='month') DESC LIMIT 1),'');
$$;
REVOKE ALL ON FUNCTION public.recurring_note(uuid,date) FROM public,anon,authenticated;

CREATE FUNCTION public.recurring_edit_preview(p_data jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid();sid uuid;mo date;start_month date;sc text;policy text;item jsonb;current_data jsonb;next_data jsonb;changes jsonb:='{}';field text;fields text[]:=ARRAY['title','amount_minor','category','emoji','method','card_id','payment_channel','cash_share_minor','periods','due_day','essential','recurring','notes'];r public.salary_rules%rowtype;x record;protected jsonb:='[]';conflicts jsonb:='[]';keys jsonb;versions integer;last_month date;unlimited boolean;fingerprint text;stop date;
BEGIN
 IF uid IS NULL OR NOT public.is_owner() THEN RAISE EXCEPTION 'Access denied' USING errcode='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'RS_INVALID';END IF;
 sid:=(p_data->>'series_id')::uuid;mo:=(p_data->>'month')::date;sc:=coalesce(p_data->>'scope','forward');policy:=coalesce(p_data->>'override_policy','replace_changed');
 IF mo IS NULL OR extract(day FROM mo)<>1 OR sc NOT IN('month','forward','series') OR policy NOT IN('replace_changed','keep') THEN RAISE EXCEPTION 'RS_INVALID';END IF;
 IF NOT public.recurring_series_owned(sid) THEN RAISE EXCEPTION 'RS_UNAVAILABLE';END IF;
 SELECT value INTO item FROM jsonb_array_elements(public.salary_occurrences(mo)) WHERE value->>'series_id'=sid::text;
 SELECT * INTO r FROM public.salary_rules WHERE user_id=uid AND series_id=sid AND NOT archived AND effective_from<=mo AND (effective_to IS NULL OR effective_to>=mo) ORDER BY effective_from DESC,created_at DESC LIMIT 1;
 IF item IS NULL OR r.id IS NULL OR r.kind='income' THEN RAISE EXCEPTION 'RS_UNAVAILABLE';END IF;
 IF EXISTS(SELECT 1 FROM public.salary_rules a JOIN public.salary_rules b ON a.user_id=b.user_id AND a.series_id=b.series_id AND a.id<b.id WHERE a.user_id=uid AND a.series_id=sid AND NOT a.archived AND NOT b.archived AND daterange(a.effective_from,coalesce(a.effective_to,'infinity'::date),'[]')&&daterange(b.effective_from,coalesce(b.effective_to,'infinity'::date),'[]')) THEN RAISE EXCEPTION 'RS_OVERLAP';END IF;
 IF p_data->>'method' IN('debit','bank','split') THEN p_data:=p_data||jsonb_build_object('payment_channel',p_data->>'method','method','cash');END IF;
 current_data:=jsonb_build_object('title',item->>'title','amount_minor',coalesce(item->>'planned_minor',item->>'amount_minor')::bigint,'category',item->'category','emoji',item->>'emoji','method',item->>'method','card_id',item->'card_id','payment_channel',item->'payment_channel','cash_share_minor',coalesce((item->>'cash_share_minor')::bigint,0),'periods',(item->>'periods')::int,'due_day',(item->>'due_day')::int,'essential',(item->>'essential')::boolean,'recurring',(item->>'recurring')::boolean,'notes',public.recurring_note(sid,mo));
 next_data:=current_data||p_data;
 -- Normalize JSON money/date/boolean types before comparing a sparse change set.
 next_data:=next_data||jsonb_build_object('amount_minor',(next_data->>'amount_minor')::bigint,'cash_share_minor',coalesce((next_data->>'cash_share_minor')::bigint,0),'periods',(next_data->>'periods')::int,'due_day',(next_data->>'due_day')::int,'essential',(next_data->>'essential')::boolean,'recurring',(next_data->>'recurring')::boolean);
 IF (p_data ? 'kind' AND p_data->>'kind' IS DISTINCT FROM r.kind) OR jsonb_typeof(next_data->'title') IS DISTINCT FROM 'string' OR jsonb_typeof(next_data->'emoji') IS DISTINCT FROM 'string' OR jsonb_typeof(next_data->'category') NOT IN('string','null') OR next_data->>'periods' IS NULL OR next_data->>'due_day' IS NULL OR length(trim(coalesce(next_data->>'title',''))) NOT BETWEEN 1 AND 120 OR (next_data->>'amount_minor')::bigint NOT BETWEEN 0 AND 1000000000000 OR next_data->>'method' NOT IN('cash','visa','credit') OR (next_data->>'periods')::int NOT BETWEEN 1 AND 120 OR (next_data->>'due_day')::int NOT BETWEEN 1 AND 31 OR length(coalesce(next_data->>'emoji',''))>16 OR length(coalesce(next_data->>'category',''))>80 OR jsonb_typeof(next_data->'notes') IS DISTINCT FROM 'string' OR length(next_data->>'notes')>4000 OR next_data->>'essential' IS NULL OR next_data->>'recurring' IS NULL OR next_data->>'amount_minor' IS NULL OR next_data->>'method' IS NULL THEN RAISE EXCEPTION 'RS_INVALID';END IF;
 IF next_data->>'method'='cash' THEN
  next_data:=next_data||jsonb_build_object('card_id',NULL,'payment_channel',coalesce(next_data->>'payment_channel','cash'));
  IF next_data->>'payment_channel' IS NULL OR next_data->>'payment_channel' NOT IN('cash','debit','bank','split') OR next_data->>'payment_channel'='split' AND ((next_data->>'cash_share_minor')::bigint<0 OR (next_data->>'cash_share_minor')::bigint>(next_data->>'amount_minor')::bigint) THEN RAISE EXCEPTION 'RS_INVALID';END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM public.credit_profiles p JOIN public.accounts a ON a.id=p.card_id WHERE p.user_id=uid AND p.card_id=(next_data->>'card_id')::uuid AND a.archived_at IS NULL) THEN RAISE EXCEPTION 'RS_CARD';END IF;
  next_data:=next_data||jsonb_build_object('payment_channel',NULL,'cash_share_minor',0);
 END IF;
 FOREACH field IN ARRAY fields LOOP IF next_data->field IS DISTINCT FROM current_data->field THEN changes:=changes||jsonb_build_object(field,next_data->field);END IF;END LOOP;
 start_month:=greatest(CASE WHEN sc='series' THEN date_trunc('month',now() AT TIME ZONE 'Africa/Cairo')::date ELSE mo END,date_trunc('month',now() AT TIME ZONE 'Africa/Cairo')::date);
 SELECT min(stopped_from) INTO stop FROM public.salary_rules WHERE user_id=uid AND series_id=sid;
 SELECT count(*),min(greatest(effective_from,start_month)),bool_or(effective_to IS NULL AND stopped_from IS NULL),max(least(coalesce(effective_to,'9999-12-01'::date),coalesce(stop-interval '1 month','9999-12-01'::date))) INTO versions,start_month,unlimited,last_month FROM public.salary_rules WHERE user_id=uid AND series_id=sid AND NOT archived AND (effective_to IS NULL OR effective_to>=start_month) AND (stop IS NULL OR stop>greatest(effective_from,start_month));
 IF sc='month' THEN start_month:=mo;unlimited:=false;last_month:=mo;END IF;
 IF sc<>'month' AND changes->>'recurring'='false' THEN unlimited:=false;last_month:=start_month;END IF;
 IF sc<>'month' AND changes->>'recurring'='true' AND EXISTS(SELECT 1 FROM public.salary_rules candidate WHERE candidate.user_id=uid AND candidate.series_id=sid AND NOT candidate.archived AND NOT candidate.recurring AND candidate.legacy_obligation_id IS NULL AND candidate.effective_to=r.effective_from AND candidate.effective_to>=start_month AND NOT EXISTS(SELECT 1 FROM public.salary_rules n WHERE n.user_id=uid AND n.series_id=sid AND NOT n.archived AND n.effective_from>candidate.effective_from)) THEN unlimited:=true;END IF;
 FOR x IN SELECT month FROM public.salary_payments WHERE user_id=uid AND series_id=sid UNION SELECT month FROM public.salary_overrides WHERE user_id=uid AND series_id=sid UNION SELECT p.month FROM public.salary_rules sr JOIN public.plan_items p ON p.id=sr.legacy_plan_id WHERE sr.user_id=uid AND sr.series_id=sid UNION SELECT mo LOOP
  IF (x.month=mo OR sc<>'month' AND x.month>=coalesce(start_month,mo)) AND public.recurring_protection(sid,x.month) IS NOT NULL THEN protected:=protected||jsonb_build_array(jsonb_build_object('month',x.month,'reason',public.recurring_protection(sid,x.month)));END IF;
 END LOOP;
 FOR x IN SELECT month,patch FROM public.salary_overrides WHERE user_id=uid AND series_id=sid AND (sc='month' AND month=mo OR sc<>'month' AND month>=start_month) LOOP
  IF public.recurring_protection(sid,x.month) IS NOT NULL THEN CONTINUE;END IF;
  SELECT coalesce(jsonb_agg(key ORDER BY key),'[]') INTO keys FROM jsonb_object_keys(changes) key WHERE key<>'notes' AND x.patch ? key;
  IF keys<>'[]' THEN conflicts:=conflicts||jsonb_build_array(jsonb_build_object('month',x.month,'fields',keys));END IF;
 END LOOP;
 IF changes ? 'notes' THEN FOR x IN SELECT effective_from,scope FROM public.financial_notes WHERE user_id=uid AND entity='salary_rule' AND target_id=sid AND (sc='month' AND effective_from=mo OR sc<>'month' AND effective_from>=start_month) LOOP
  IF public.recurring_protection(sid,x.effective_from) IS NULL THEN conflicts:=conflicts||jsonb_build_array(jsonb_build_object('month',x.effective_from,'fields',jsonb_build_array('notes'),'note_scope',x.scope));END IF;
 END LOOP;END IF;
 fingerprint:=md5(jsonb_build_object('data',p_data-'expected','tables',public.export_finance()->'tables','cairo_month',date_trunc('month',now() AT TIME ZONE 'Africa/Cairo'))::text);
 RETURN jsonb_build_object('version',13,'series_id',sid,'scope',sc,'from_month',start_month,'through_month',CASE WHEN unlimited THEN NULL ELSE last_month END,'unlimited',unlimited,'selected_month',mo,'override_policy',policy,'changes',changes,'changed_fields',(SELECT coalesce(jsonb_agg(key ORDER BY key),'[]') FROM jsonb_object_keys(changes) key),'protected_months',protected,'override_conflicts',conflicts,'future_versions',versions,'stop_month',stop,'historical_before',date_trunc('month',now() AT TIME ZONE 'Africa/Cairo')::date,'eligible',coalesce(versions,0)>0 AND (sc<>'month' OR public.recurring_protection(sid,mo) IS NULL),'token',fingerprint);
END$$;
REVOKE ALL ON FUNCTION public.recurring_edit_preview(jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.recurring_edit_preview(jsonb) TO authenticated;

CREATE FUNCTION public.recurring_edit_command(p_key uuid,p_action text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid();old public.operation_requests%rowtype;req jsonb;plan jsonb;changes jsonb;fields text[];field text;sid uuid;mo date;start_month date;sc text;policy text;r public.salary_rules%rowtype;updated public.salary_rules%rowtype;body jsonb;finish date;next_start date;stop_month date;stop_note text;x record;item jsonb;pins jsonb:='[]';pin jsonb;memo text;result jsonb;changed_keys text[];
BEGIN
 IF uid IS NULL OR NOT public.is_owner() THEN RAISE EXCEPTION 'Access denied' USING errcode='42501';END IF;
 IF p_key IS NULL OR p_action IS DISTINCT FROM 'edit' OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'RS_INVALID';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(uid::text,0));req:=jsonb_build_array('recurring_edit',p_action,p_data);
 SELECT * INTO old FROM public.operation_requests WHERE user_id=uid AND key=p_key;
 IF FOUND THEN IF old.request<>req THEN RAISE EXCEPTION 'Idempotency conflict';END IF;RETURN old.result;END IF;
 plan:=public.recurring_edit_preview(p_data);
 IF p_data->>'expected' IS NULL OR p_data->>'expected' IS DISTINCT FROM plan->>'token' THEN RAISE EXCEPTION 'RS_STALE';END IF;
 IF NOT (plan->>'eligible')::boolean THEN RAISE EXCEPTION 'RS_PROTECTED';END IF;
 changes:=plan->'changes';IF changes='{}' THEN RAISE EXCEPTION 'RS_NO_CHANGES';END IF;
 sid:=(plan->>'series_id')::uuid;mo:=(plan->>'selected_month')::date;start_month:=(plan->>'from_month')::date;sc:=plan->>'scope';policy:=plan->>'override_policy';stop_month:=(plan->>'stop_month')::date;
 IF stop_month IS NOT NULL THEN stop_note:=public.recurring_note(sid,stop_month);END IF;
 SELECT coalesce(array_agg(key),ARRAY[]::text[]) INTO changed_keys FROM jsonb_object_keys(changes-'notes') key;
 -- Pin only protected exceptions in the edited range, before changing any template.
 FOR pin IN SELECT value FROM jsonb_array_elements(plan->'protected_months') LOOP
  IF sc<>'month' AND (pin->>'month')::date<start_month THEN CONTINUE;END IF;
  SELECT value INTO item FROM jsonb_array_elements(public.salary_occurrences((pin->>'month')::date)) WHERE value->>'series_id'=sid::text;
  pins:=pins||jsonb_build_array(jsonb_build_object('month',pin->>'month','item',item,'notes',public.recurring_note(sid,(pin->>'month')::date)));
 END LOOP;
 IF changes-'notes'<>'{}' THEN
 IF sc='month' THEN
  INSERT INTO public.salary_overrides(user_id,series_id,month,patch) VALUES(uid,sid,mo,(changes-'notes')||'{"live_plan":true}') ON CONFLICT(user_id,series_id,month) DO UPDATE SET patch=public.salary_overrides.patch||excluded.patch;
 ELSE
  stop_month:=(plan->>'stop_month')::date;
  -- A stopped future template remains exactly as it was, including its display metadata.
  IF stop_month IS NOT NULL THEN
   FOR r IN SELECT * FROM public.salary_rules WHERE user_id=uid AND series_id=sid AND NOT archived AND effective_from<stop_month AND (effective_to IS NULL OR effective_to>=stop_month) LOOP
    body:=to_jsonb(r)||jsonb_build_object('id',gen_random_uuid(),'effective_from',stop_month,'legacy_plan_id',NULL,'created_at',now());
    INSERT INTO public.salary_rules SELECT * FROM jsonb_populate_record(NULL::public.salary_rules,body);
    UPDATE public.salary_rules SET effective_to=(stop_month-interval '1 month')::date WHERE id=r.id;
   END LOOP;
  END IF;
  FOR r IN SELECT * FROM public.salary_rules WHERE user_id=uid AND series_id=sid AND NOT archived AND (effective_to IS NULL OR effective_to>=start_month) AND (stop_month IS NULL OR effective_from<stop_month) ORDER BY effective_from,created_at LOOP
   IF changes->>'recurring'='false' AND r.effective_from>start_month THEN UPDATE public.salary_rules SET archived=true WHERE id=r.id;CONTINUE;END IF;
   body:=to_jsonb(r)||(changes-'notes');
   IF changes ? 'amount_minor' THEN body:=body||jsonb_build_object('base_minor',(changes->>'amount_minor')::bigint);END IF;
   finish:=r.effective_to;
   IF changes->>'recurring'='false' THEN finish:=least(coalesce(finish,start_month),start_month);
   ELSIF changes->>'recurring'='true' AND NOT r.recurring AND r.legacy_obligation_id IS NULL AND r.effective_to=r.effective_from THEN
    SELECT min(effective_from) INTO next_start FROM public.salary_rules WHERE user_id=uid AND series_id=sid AND NOT archived AND effective_from>r.effective_from;
    finish:=(next_start-interval '1 month')::date;
   END IF;
   IF r.effective_from<start_month THEN
    UPDATE public.salary_rules SET effective_to=(start_month-interval '1 month')::date WHERE id=r.id;
    body:=body||jsonb_build_object('id',gen_random_uuid(),'effective_from',start_month,'effective_to',finish,'legacy_plan_id',NULL,'live_plan',true,'created_at',now());
    INSERT INTO public.salary_rules SELECT * FROM jsonb_populate_record(NULL::public.salary_rules,body);
   ELSE
    SELECT * INTO updated FROM jsonb_populate_record(NULL::public.salary_rules,body);
    UPDATE public.salary_rules SET title=updated.title,amount_minor=updated.amount_minor,base_minor=updated.base_minor,category=updated.category,emoji=updated.emoji,method=updated.method,card_id=updated.card_id,payment_channel=updated.payment_channel,cash_share_minor=updated.cash_share_minor,periods=updated.periods,due_day=updated.due_day,essential=updated.essential,recurring=updated.recurring,live_plan=true,effective_to=finish WHERE id=r.id;
   END IF;
  END LOOP;
  -- Replace ONLY keys explicitly changed; unrelated customizations and lifecycle flags survive.
  FOR x IN SELECT month,patch FROM public.salary_overrides WHERE user_id=uid AND series_id=sid AND month>=start_month LOOP
   IF public.recurring_protection(sid,x.month) IS NOT NULL THEN CONTINUE;END IF;
   IF policy='replace_changed' OR x.month=mo THEN
    UPDATE public.salary_overrides SET patch=patch-changed_keys WHERE user_id=uid AND series_id=sid AND month=x.month;
   END IF;
  END LOOP;
 END IF;
 -- Freeze paid/completed/cancelled exceptions; no payment or journal row is changed.
 FOR pin IN SELECT value FROM jsonb_array_elements(pins) LOOP
  IF pin->'item' IS NOT NULL AND pin->'item'<>'null'::jsonb THEN
   body:=(pin->'item')-ARRAY['id','user_id','series_id','month','effective_from','effective_to','archived'];
   body:=body||jsonb_build_object('amount_minor',coalesce(pin#>>'{item,planned_minor}',pin#>>'{item,amount_minor}')::bigint,'category',pin#>'{item,category}','live_plan',true);
   INSERT INTO public.salary_overrides(user_id,series_id,month,patch) VALUES(uid,sid,(pin->>'month')::date,body) ON CONFLICT(user_id,series_id,month) DO UPDATE SET patch=public.salary_overrides.patch||excluded.patch;
  END IF;
 END LOOP;
 END IF;
 IF changes ? 'notes' THEN
  memo:=changes->>'notes';
  IF sc='month' THEN
   INSERT INTO public.financial_notes(user_id,entity,target_id,effective_from,scope,notes) VALUES(uid,'salary_rule',sid,mo,'month',memo) ON CONFLICT(user_id,entity,target_id,effective_from,scope) DO UPDATE SET notes=excluded.notes;
  ELSE
   UPDATE public.financial_notes SET notes=memo WHERE user_id=uid AND entity='salary_rule' AND target_id=sid AND effective_from>=start_month AND (stop_month IS NULL OR effective_from<stop_month) AND (policy='replace_changed' OR effective_from=mo) AND (scope='forward' OR public.recurring_protection(sid,effective_from) IS NULL);
   INSERT INTO public.financial_notes(user_id,entity,target_id,effective_from,scope,notes) VALUES(uid,'salary_rule',sid,start_month,'forward',memo) ON CONFLICT(user_id,entity,target_id,effective_from,scope) DO UPDATE SET notes=excluded.notes;
   -- The selected occurrence changes even when its own month note overrode the old template.
   IF public.recurring_protection(sid,mo) IS NULL AND public.recurring_note(sid,mo) IS DISTINCT FROM memo THEN
    INSERT INTO public.financial_notes(user_id,entity,target_id,effective_from,scope,notes) VALUES(uid,'salary_rule',sid,mo,'month',memo) ON CONFLICT(user_id,entity,target_id,effective_from,scope) DO UPDATE SET notes=excluded.notes;
   END IF;
   IF stop_month IS NOT NULL AND stop_month>start_month THEN
    INSERT INTO public.financial_notes(user_id,entity,target_id,effective_from,scope,notes) VALUES(uid,'salary_rule',sid,stop_month,'forward',stop_note) ON CONFLICT(user_id,entity,target_id,effective_from,scope) DO UPDATE SET notes=excluded.notes;
   END IF;
   FOR pin IN SELECT value FROM jsonb_array_elements(pins) LOOP
    INSERT INTO public.financial_notes(user_id,entity,target_id,effective_from,scope,notes) VALUES(uid,'salary_rule',sid,(pin->>'month')::date,'month',pin->>'notes') ON CONFLICT(user_id,entity,target_id,effective_from,scope) DO UPDATE SET notes=excluded.notes;
   END LOOP;
  END IF;
 END IF;
 PERFORM public.assert_financial_integrity(uid);
 result:=jsonb_build_object('series_id',sid,'scope',sc,'from_month',start_month,'protected_months',plan->'protected_months','changed_fields',plan->'changed_fields','saved',true);
 INSERT INTO public.operation_requests(user_id,key,request,result) VALUES(uid,p_key,req,result);RETURN result;
END$$;
REVOKE ALL ON FUNCTION public.recurring_edit_command(uuid,text,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.recurring_edit_command(uuid,text,jsonb) TO authenticated;

-- Existing clients also use the same scoped engine; an omitted scope now means forward.
-- Preserve their original idempotency signature, including requests issued before this migration.
ALTER FUNCTION public.salary_command(uuid,text,jsonb) RENAME TO salary_command_v12;
REVOKE ALL ON FUNCTION public.salary_command_v12(uuid,text,jsonb) FROM public,anon,authenticated;
CREATE FUNCTION public.salary_command(p_key uuid,p_action text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old public.operation_requests%rowtype;req jsonb;data jsonb;preview jsonb;result jsonb;BEGIN
 IF auth.uid() IS NULL OR NOT public.is_owner() THEN RAISE EXCEPTION 'Access denied' USING errcode='42501';END IF;
 IF (p_action='item_edit' OR p_action='notes_set' AND p_data->>'entity'='salary_rule') AND public.recurring_series_owned(CASE WHEN p_action='notes_set' THEN (p_data->>'target_id')::uuid ELSE (p_data->>'series_id')::uuid END) THEN
  IF p_key IS NULL THEN RAISE EXCEPTION 'RS_INVALID';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));req:=jsonb_build_array('salary',p_action,p_data);
  SELECT * INTO old FROM public.operation_requests WHERE user_id=auth.uid() AND key=p_key;
  IF FOUND THEN IF old.request<>req THEN RAISE EXCEPTION 'Idempotency conflict';END IF;RETURN old.result;END IF;
  data:=p_data||jsonb_build_object('series_id',CASE WHEN p_action='notes_set' THEN p_data->>'target_id' ELSE p_data->>'series_id' END,'scope',coalesce(p_data->>'scope','forward'));
  preview:=public.recurring_edit_preview(data);
  IF preview->'changes'='{}' THEN result:=jsonb_build_object('series_id',p_data->>'series_id','saved',true,'no_changes',true);
  ELSE result:=public.recurring_edit_command(gen_random_uuid(),'edit',data||jsonb_build_object('expected',preview->>'token'));END IF;
  INSERT INTO public.operation_requests(user_id,key,request,result) VALUES(auth.uid(),p_key,req,result);RETURN result;
 END IF;
 RETURN public.salary_command_v12(p_key,p_action,p_data);
END$$;
REVOKE ALL ON FUNCTION public.salary_command(uuid,text,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.salary_command(uuid,text,jsonb) TO authenticated;

-- Advertise capability without changing existing calculations or posting APIs.
ALTER FUNCTION public.salary_snapshot(date,jsonb) RENAME TO salary_snapshot_v12;
REVOKE ALL ON FUNCTION public.salary_snapshot_v12(date,jsonb) FROM public,anon,authenticated;
CREATE FUNCTION public.salary_snapshot(p_month date,p_scenario jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;items jsonb;BEGIN
 result:=public.salary_snapshot_v12(p_month,p_scenario);
 SELECT coalesce(jsonb_agg(value||jsonb_build_object('recurring_series',public.recurring_series_owned((value->>'series_id')::uuid))),'[]') INTO items FROM jsonb_array_elements(result->'items');
 RETURN result||jsonb_build_object('recurring_edit_version',13,'items',items);
END$$;
REVOKE ALL ON FUNCTION public.salary_snapshot(date,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.salary_snapshot(date,jsonb) TO authenticated;
ALTER FUNCTION public.export_finance() RENAME TO export_finance_v12;
REVOKE ALL ON FUNCTION public.export_finance_v12() FROM public,anon,authenticated;
CREATE FUNCTION public.export_finance() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$BEGIN RETURN jsonb_set(public.export_finance_v12(),'{schema_version}','13');END$$;
REVOKE ALL ON FUNCTION public.export_finance() FROM public,anon;
GRANT EXECUTE ON FUNCTION public.export_finance() TO authenticated;
ALTER FUNCTION public.data_command(uuid,text,jsonb) RENAME TO data_command_v12;
REVOKE ALL ON FUNCTION public.data_command_v12(uuid,text,jsonb) FROM public,anon,authenticated;
CREATE FUNCTION public.data_command(p_key uuid,p_action text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$DECLARE payload jsonb;converted text;BEGIN
 IF auth.uid() IS NULL OR NOT public.is_owner() THEN RAISE EXCEPTION 'Access denied' USING errcode='42501';END IF;
 IF p_action='restore' THEN
  IF p_data->>'payload_text' IS NULL OR octet_length(p_data->>'payload_text')>20000000 OR encode(sha256(convert_to(p_data->>'payload_text','UTF8')),'hex') IS DISTINCT FROM p_data->>'sha256' THEN RAISE EXCEPTION 'Invalid backup checksum or size';END IF;
  payload:=(p_data->>'payload_text')::jsonb;
  IF payload->>'schema_version'='13' THEN converted:=jsonb_set(payload,'{schema_version}','12')::text;p_data:=jsonb_build_object('payload_text',converted,'sha256',encode(sha256(convert_to(converted,'UTF8')),'hex'));END IF;
 END IF;
 RETURN public.data_command_v12(p_key,p_action,p_data);
END$$;
REVOKE ALL ON FUNCTION public.data_command(uuid,text,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.data_command(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
