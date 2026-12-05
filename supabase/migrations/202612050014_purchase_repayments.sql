-- Additive credit allocations. Review and apply manually after 013. No financial reset.
BEGIN;
DO $$BEGIN
 IF to_regprocedure('public.recurring_edit_preview(jsonb)') IS NULL THEN RAISE EXCEPTION 'Apply migration 013 first';END IF;
 IF to_regprocedure('public.credit_repayment_state(uuid,integer,text,text)') IS NOT NULL THEN RAISE EXCEPTION 'Migration 014 already installed';END IF;
 IF EXISTS(SELECT 1 FROM public.credit_due_state WHERE NOT cancelled AND paid_minor::numeric>gross_minor::numeric) THEN RAISE EXCEPTION 'Existing due allocations need review; no changes made';END IF;
 IF EXISTS(SELECT 1 FROM public.credit_applications a JOIN public.credit_events e ON e.id=a.event_id WHERE a.kind='payment' AND NOT e.cancelled GROUP BY e.id HAVING sum(a.amount_minor)>e.amount_minor) THEN RAISE EXCEPTION 'Existing repayment allocations need review; no changes made';END IF;
END$$;
-- NULL means no historical modification timestamp was recorded. Never invent old times.
ALTER TABLE public.credit_events ADD COLUMN updated_at timestamptz;
ALTER TABLE public.credit_events ADD COLUMN purchase_date date;
ALTER TABLE public.credit_events ADD COLUMN audit_data jsonb;
ALTER TABLE public.credit_events ADD COLUMN allocation_mode text CHECK(allocation_mode IS NULL OR allocation_mode='selected');
-- Old allocation times stay unknown; only new allocations receive a database timestamp.
ALTER TABLE public.credit_applications ADD COLUMN created_at timestamptz;
ALTER TABLE public.credit_applications ALTER COLUMN created_at SET DEFAULT clock_timestamp();
CREATE FUNCTION public.credit_event_timestamps() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$BEGIN
 IF current_setting('my_money.restore',true)='true' THEN RETURN NEW;END IF;
 IF TG_OP='INSERT' THEN
  -- Restore retains genuine timestamps from an authenticated, validated backup.
  IF current_setting('my_money.restore',true) IS DISTINCT FROM 'true' THEN NEW.created_at:=clock_timestamp();END IF;
  IF NEW.kind IN('purchase','installment','cash_advance') THEN NEW.purchase_date:=coalesce(nullif(current_setting('my_money.purchase_original_date',true),'')::date,NEW.purchase_date,NEW.event_date);END IF;
 ELSE
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN RAISE EXCEPTION 'Creation timestamp is immutable';END IF;
  NEW.purchase_date:=coalesce(OLD.purchase_date,CASE WHEN OLD.kind IN('purchase','installment','cash_advance') THEN OLD.event_date END);
  IF to_jsonb(NEW)-'updated_at' IS DISTINCT FROM to_jsonb(OLD)-'updated_at' THEN NEW.updated_at:=clock_timestamp();END IF;
 END IF;RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION public.credit_event_timestamps() FROM public,anon,authenticated;
CREATE TRIGGER credit_event_timestamps BEFORE INSERT OR UPDATE ON public.credit_events FOR EACH ROW EXECUTE FUNCTION public.credit_event_timestamps();
-- Correction audit is metadata only: never a second bank repayment or journal entry.
ALTER FUNCTION public.credit_workflow_command(uuid,text,jsonb) RENAME TO credit_workflow_command_v13;
REVOKE ALL ON FUNCTION public.credit_workflow_command_v13(uuid,text,jsonb) FROM public,anon,authenticated;
CREATE FUNCTION public.credit_workflow_command(p_key uuid,p_action text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous jsonb;r jsonb;target uuid;BEGIN
 IF auth.uid() IS NULL OR NOT public.is_owner() THEN RAISE EXCEPTION 'Access denied' USING errcode='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 IF EXISTS(SELECT 1 FROM public.operation_requests WHERE user_id=auth.uid() AND key=p_key) THEN RETURN public.credit_workflow_command_v13(p_key,p_action,p_data);END IF;
 IF p_action='edit' THEN SELECT to_jsonb(e)||jsonb_build_object('notes',(SELECT notes FROM public.financial_notes WHERE user_id=auth.uid() AND entity='credit_event' AND target_id=e.id LIMIT 1)) INTO previous FROM public.credit_events e WHERE e.user_id=auth.uid() AND e.id=(p_data->>'event_id')::uuid;END IF;
 IF previous->>'kind'='repayment' AND previous->>'allocation_mode'='selected' AND ((p_data->>'amount_minor')::bigint<>(previous->>'amount_minor')::bigint OR coalesce((p_data->>'date')::date,(now() AT TIME ZONE 'Africa/Cairo')::date)<>(previous->>'event_date')::date OR coalesce(p_data->>'payment_channel',previous->>'settlement_channel') IS DISTINCT FROM previous->>'settlement_channel') THEN RAISE EXCEPTION 'PA_PAYMENT_CORRECTION';END IF;
 IF previous->>'kind' IN('purchase','installment','cash_advance') THEN PERFORM set_config('my_money.purchase_original_date',coalesce(previous->>'purchase_date',previous->>'event_date'),true);END IF;
 r:=public.credit_workflow_command_v13(p_key,p_action,p_data);PERFORM set_config('my_money.purchase_original_date','',true);target:=(r->>'id')::uuid;
 IF previous IS NOT NULL THEN
  IF p_data ? 'notes' AND p_data->>'notes' IS DISTINCT FROM coalesce(previous->>'notes','') THEN UPDATE public.credit_events SET updated_at=clock_timestamp() WHERE id=target AND user_id=auth.uid();END IF;
  -- Replacement preserves the originally recorded purchase date, even if effective date changes.
  IF target::text<>previous->>'id' THEN UPDATE public.credit_events SET purchase_date=coalesce((previous->>'purchase_date')::date,(previous->>'event_date')::date) WHERE id=target AND user_id=auth.uid();END IF;
  INSERT INTO public.credit_events(user_id,card_id,kind,title,amount_minor,original_minor,event_date,reference_id,audit_data)
  SELECT auth.uid(),e.card_id,'correction',e.title,0,0,(now() AT TIME ZONE 'Africa/Cairo')::date,(previous->>'id')::uuid,jsonb_build_object('action','edit','before',previous,'after',to_jsonb(e),'notes_after',p_data->>'notes','replacement_id',target) FROM public.credit_events e WHERE e.id=target AND e.user_id=auth.uid();
 END IF;RETURN r;
END$$;
REVOKE ALL ON FUNCTION public.credit_workflow_command(uuid,text,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.credit_workflow_command(uuid,text,jsonb) TO authenticated;

-- A single event lookup must not load another 50-event page for every history row.
CREATE OR REPLACE FUNCTION public.credit_event_details(p_event_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid();e public.credit_events%rowtype;paid numeric;refunded numeric;dues jsonb;locked boolean;BEGIN
 IF uid IS NULL OR NOT public.is_owner() THEN RAISE EXCEPTION 'Access denied' USING errcode='42501';END IF;
 SELECT * INTO e FROM public.credit_events WHERE id=p_event_id AND user_id=uid;
 IF NOT FOUND THEN RAISE EXCEPTION 'CW_UNAVAILABLE';END IF;
 SELECT coalesce(sum(paid_minor::numeric),0),coalesce(jsonb_agg(to_jsonb(d) ORDER BY due_date,sequence) FILTER(WHERE NOT cancelled AND gross_minor::numeric>0),'[]') INTO paid,dues FROM public.credit_due_state d WHERE user_id=uid AND event_id=e.id;
 SELECT coalesce(sum(amount_minor),0) INTO refunded FROM public.credit_events WHERE user_id=uid AND reference_id=e.id AND kind='refund' AND NOT cancelled;
 locked:=paid>0 OR refunded>0 OR e.legacy_obligation_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.salary_payments WHERE user_id=uid AND card_event_id=e.id AND NOT voided) OR EXISTS(SELECT 1 FROM public.card_statements WHERE user_id=uid AND account_id=e.card_id AND end_date>=e.event_date);
 RETURN to_jsonb(e)||jsonb_build_object('paid_minor',paid::text,'refunded_minor',refunded::text,'net_minor',greatest(e.amount_minor-refunded,0)::text,'protected',locked,'dues',dues,'notes',coalesce((SELECT notes FROM public.financial_notes WHERE user_id=uid AND entity='credit_event' AND target_id=e.id AND scope='forward' AND effective_from='0001-01-01'),''),'funding_account_id',(SELECT source_id FROM public.transactions WHERE id=e.transaction_id AND user_id=uid),'fingerprint',public.credit_event_token(e.id));
END$$;
REVOKE ALL ON FUNCTION public.credit_event_details(uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.credit_event_details(uuid) TO authenticated;

CREATE FUNCTION public.credit_repayment_state(p_card_id uuid,p_offset integer DEFAULT 0,p_sort text DEFAULT 'recorded',p_filter text DEFAULT 'all') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid();r jsonb;targets jsonb;history jsonb;n bigint;unallocated numeric;BEGIN
 IF uid IS NULL OR NOT public.is_owner() THEN RAISE EXCEPTION 'Access denied' USING errcode='42501';END IF;
 IF p_offset IS NULL OR p_offset<0 OR p_offset>100000 OR p_sort NOT IN('recorded','effective') OR p_filter NOT IN('all','purchase','repayment','refund','correction') THEN RAISE EXCEPTION 'CW_INVALID';END IF;
 r:=public.credit_card_details(p_card_id,0);
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'event_id',d.event_id,'title',d.title,'kind',d.kind,'due_date',d.due_date,'purchase_date',coalesce(e.purchase_date,e.event_date),'effective_date',e.event_date,'original_minor',e.original_minor::text,'gross_minor',d.gross_minor,'paid_minor',d.paid_minor,'remaining_minor',d.remaining_minor,'sequence',d.sequence,'periods',(SELECT max(sequence) FROM public.credit_dues WHERE event_id=e.id)) ORDER BY d.due_date,d.sequence,d.id),'[]') INTO targets FROM public.credit_due_state d JOIN public.credit_events e ON e.id=d.event_id WHERE d.user_id=uid AND d.card_id=p_card_id AND NOT d.cancelled AND d.gross_minor::numeric>0;
 SELECT count(*) INTO n FROM public.credit_events e WHERE user_id=uid AND card_id=p_card_id AND (p_filter='all' OR CASE WHEN p_filter='purchase' THEN kind IN('purchase','installment','cash_advance','opening') ELSE kind=p_filter END);
 SELECT coalesce(jsonb_agg(public.credit_event_details(q.id) ORDER BY q.sort_date DESC,q.created_at DESC,q.id DESC),'[]') INTO history FROM (SELECT e.id,e.created_at,CASE WHEN p_sort='effective' THEN e.event_date::timestamp AT TIME ZONE 'Africa/Cairo' ELSE e.created_at END sort_date FROM public.credit_events e WHERE user_id=uid AND card_id=p_card_id AND (p_filter='all' OR CASE WHEN p_filter='purchase' THEN kind IN('purchase','installment','cash_advance','opening') ELSE kind=p_filter END) ORDER BY sort_date DESC,e.created_at DESC,e.id DESC LIMIT 50 OFFSET p_offset) q;
 SELECT coalesce(sum(e.amount_minor-coalesce((SELECT sum(a.amount_minor) FROM public.credit_applications a WHERE a.event_id=e.id AND a.kind='payment'),0)),0) INTO unallocated FROM public.credit_events e WHERE e.user_id=uid AND e.card_id=p_card_id AND e.kind='repayment' AND NOT e.cancelled;
 RETURN r||jsonb_build_object('repayment_version',14,'events',history,'record_count',n,'targets',targets,'unallocated_minor',unallocated::text,'unallocated_payments',coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'event_date',e.event_date,'remaining_minor',(e.amount_minor-coalesce((SELECT sum(a.amount_minor) FROM public.credit_applications a WHERE a.event_id=e.id AND a.kind='payment'),0))::text) ORDER BY e.created_at DESC,e.id DESC) FROM public.credit_events e WHERE e.user_id=uid AND e.card_id=p_card_id AND e.kind='repayment' AND NOT e.cancelled AND e.amount_minor>coalesce((SELECT sum(a.amount_minor) FROM public.credit_applications a WHERE a.event_id=e.id AND a.kind='payment'),0)),'[]'));
END$$;
REVOKE ALL ON FUNCTION public.credit_repayment_state(uuid,integer,text,text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.credit_repayment_state(uuid,integer,text,text) TO authenticated;

CREATE FUNCTION public.credit_repayment_preview(p_data jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid();card uuid;amount bigint;total bigint:=0;part bigint;day date;allocation jsonb;d record;e public.credit_events%rowtype;balance numeric;available numeric;token text;rows jsonb:='[]';seen uuid[]:='{}';BEGIN
 IF uid IS NULL OR NOT public.is_owner() THEN RAISE EXCEPTION 'Access denied' USING errcode='42501';END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR jsonb_typeof(p_data->'allocations') IS DISTINCT FROM 'array' OR jsonb_array_length(p_data->'allocations')>500 THEN RAISE EXCEPTION 'CW_INVALID';END IF;
 card:=(p_data->>'card_id')::uuid;amount:=(p_data->>'amount_minor')::bigint;day:=coalesce((p_data->>'date')::date,(now() AT TIME ZONE 'Africa/Cairo')::date);
 IF amount IS NULL OR amount<=0 OR amount>1000000000000 THEN RAISE EXCEPTION 'CW_AMOUNT';END IF;
 IF day>(now() AT TIME ZONE 'Africa/Cairo')::date THEN RAISE EXCEPTION 'CW_FUTURE';END IF;
 IF coalesce(p_data->>'payment_channel','debit') NOT IN('cash','debit') THEN RAISE EXCEPTION 'CW_ACCOUNT';END IF;
 IF length(coalesce(p_data->>'notes',''))>4000 THEN RAISE EXCEPTION 'CW_NOTES';END IF;
 SELECT -b.balance_minor::numeric INTO balance FROM public.credit_profile_state b WHERE b.user_id=uid AND b.card_id=card;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.accounts WHERE user_id=uid AND id=card AND archived_at IS NULL) THEN RAISE EXCEPTION 'CW_UNAVAILABLE';END IF;
 IF p_data->>'payment_id' IS NOT NULL THEN
  SELECT * INTO e FROM public.credit_events WHERE id=(p_data->>'payment_id')::uuid AND user_id=uid AND card_id=card AND kind='repayment' AND NOT cancelled;
  IF NOT FOUND THEN RAISE EXCEPTION 'CW_UNAVAILABLE';END IF;
  SELECT e.amount_minor-coalesce(sum(a.amount_minor),0) INTO available FROM public.credit_applications a WHERE a.event_id=e.id AND a.kind='payment';
  IF amount>available THEN RAISE EXCEPTION 'CW_ALLOCATION';END IF;day:=e.event_date;
 ELSE IF amount>greatest(balance,0) THEN RAISE EXCEPTION 'Payment exceeds outstanding debt';END IF;END IF;
 FOR allocation IN SELECT value FROM jsonb_array_elements(p_data->'allocations') LOOP
  part:=(allocation->>'amount_minor')::bigint;
  SELECT ds.*,ce.event_date INTO d FROM public.credit_due_state ds JOIN public.credit_events ce ON ce.id=ds.event_id WHERE ds.id=(allocation->>'due_id')::uuid AND ds.user_id=uid AND ds.card_id=card AND NOT ds.cancelled;
  IF NOT FOUND OR part IS NULL OR part<=0 OR part>d.remaining_minor::numeric OR d.id=ANY(seen) THEN RAISE EXCEPTION 'CW_ALLOCATION';END IF;
  IF day<d.event_date THEN RAISE EXCEPTION 'PA_BEFORE_PURCHASE';END IF;
  seen:=array_append(seen,d.id);total:=total+part;
  rows:=rows||jsonb_build_array(jsonb_build_object('due_id',d.id,'title',d.title,'due_date',d.due_date,'amount_minor',part::text,'remaining_before_minor',d.remaining_minor,'remaining_after_minor',(d.remaining_minor::numeric-part)::text));
 END LOOP;
 IF total>amount OR e.id IS NOT NULL AND total<>amount THEN RAISE EXCEPTION 'CW_ALLOCATION';END IF;
 token:=md5(jsonb_build_array(p_data-'expected',rows,balance,available,e.id,e.cancelled)::text);
 RETURN jsonb_build_object('token',token,'amount_minor',amount::text,'allocated_minor',total::text,'unallocated_minor',(amount-total)::text,'debt_before_minor',greatest(balance,0)::text,'debt_after_minor',greatest(balance-CASE WHEN e.id IS NULL THEN amount ELSE 0 END,0)::text,'existing_payment',e.id IS NOT NULL,'allocations',rows);
END$$;
REVOKE ALL ON FUNCTION public.credit_repayment_preview(jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.credit_repayment_preview(jsonb) TO authenticated;

CREATE FUNCTION public.credit_repayment_command(p_key uuid,p_action text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid();old public.operation_requests%rowtype;req jsonb;preview jsonb;r jsonb;event uuid;a jsonb;BEGIN
 IF uid IS NULL OR NOT public.is_owner() THEN RAISE EXCEPTION 'Access denied' USING errcode='42501';END IF;
 IF p_key IS NULL OR p_action NOT IN('repay','allocate') THEN RAISE EXCEPTION 'CW_INVALID';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(uid::text,0));req:=jsonb_build_array('purchase_repayment',p_action,p_data);
 SELECT * INTO old FROM public.operation_requests WHERE user_id=uid AND key=p_key;
 IF FOUND THEN IF old.request<>req THEN RAISE EXCEPTION 'Idempotency conflict';END IF;RETURN old.result;END IF;
 IF (p_action='allocate') IS DISTINCT FROM (p_data->>'payment_id' IS NOT NULL) THEN RAISE EXCEPTION 'CW_INVALID';END IF;
 preview:=public.credit_repayment_preview(p_data);
 IF p_data->>'expected' IS DISTINCT FROM preview->>'token' THEN RAISE EXCEPTION 'CW_STALE';END IF;
 IF p_action='repay' THEN
  r:=public.credit_workflow_command(gen_random_uuid(),'repay',p_data||jsonb_build_object('planner',true));event:=(r->>'id')::uuid;
  -- Only this newly created payment's automatic FIFO allocations are replaced.
  -- No existing purchase, journal, statement or historical payment is rewritten.
  DELETE FROM public.credit_applications WHERE event_id=event AND user_id=uid AND kind='payment';
  UPDATE public.credit_events SET allocation_mode='selected' WHERE id=event AND user_id=uid;
 ELSE event:=(p_data->>'payment_id')::uuid;
  UPDATE public.credit_events SET allocation_mode='selected' WHERE id=event AND user_id=uid;
  INSERT INTO public.credit_events(user_id,card_id,kind,title,amount_minor,original_minor,event_date,reference_id,audit_data)
  SELECT uid,card_id,'correction',title,0,0,(now() AT TIME ZONE 'Africa/Cairo')::date,event,jsonb_build_object('action','allocate_existing_payment','allocations',preview->'allocations') FROM public.credit_events WHERE id=event AND user_id=uid;
 END IF;
 FOR a IN SELECT value FROM jsonb_array_elements(preview->'allocations') LOOP
  INSERT INTO public.credit_applications(user_id,event_id,due_id,kind,amount_minor) VALUES(uid,event,(a->>'due_id')::uuid,'payment',(a->>'amount_minor')::bigint);
 END LOOP;
 PERFORM public.assert_financial_integrity(uid);
 IF EXISTS(SELECT 1 FROM public.credit_due_state WHERE user_id=uid AND paid_minor::numeric>gross_minor::numeric) THEN RAISE EXCEPTION 'CW_ALLOCATION';END IF;
 r:=preview||jsonb_build_object('id',event);INSERT INTO public.operation_requests(user_id,key,request,result) VALUES(uid,p_key,req,r);RETURN r;
END$$;
REVOKE ALL ON FUNCTION public.credit_repayment_command(uuid,text,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.credit_repayment_command(uuid,text,jsonb) TO authenticated;
-- Deferred cross-row constraints also protect legacy backend entry points and restore.
CREATE FUNCTION public.check_credit_allocations() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE uid uuid:=coalesce(NEW.user_id,OLD.user_id);BEGIN
 IF EXISTS(SELECT 1 FROM public.credit_applications a JOIN public.credit_events e ON e.id=a.event_id LEFT JOIN public.credit_dues d ON d.id=a.due_id LEFT JOIN public.credit_events purchase ON purchase.id=d.event_id WHERE a.user_id=uid AND a.kind='payment' AND NOT e.cancelled AND (e.kind<>'repayment' OR d.id IS NOT NULL AND (purchase.card_id<>e.card_id OR purchase.cancelled))) OR EXISTS(SELECT 1 FROM public.credit_applications a JOIN public.credit_events e ON e.id=a.event_id WHERE a.user_id=uid AND a.kind='payment' AND NOT e.cancelled GROUP BY e.id HAVING sum(a.amount_minor)>e.amount_minor) OR EXISTS(SELECT 1 FROM public.credit_due_state WHERE user_id=uid AND NOT cancelled AND paid_minor::numeric>gross_minor::numeric) THEN RAISE EXCEPTION 'CW_ALLOCATION';END IF;RETURN NULL;
END$$;
REVOKE ALL ON FUNCTION public.check_credit_allocations() FROM public,anon,authenticated;
CREATE CONSTRAINT TRIGGER credit_allocation_cap AFTER INSERT OR UPDATE ON public.credit_applications DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_credit_allocations();
CREATE CONSTRAINT TRIGGER credit_payment_cap AFTER INSERT OR UPDATE ON public.credit_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_credit_allocations();

ALTER FUNCTION public.salary_snapshot(date,jsonb) RENAME TO salary_snapshot_v13;
REVOKE ALL ON FUNCTION public.salary_snapshot_v13(date,jsonb) FROM public,anon,authenticated;
CREATE FUNCTION public.salary_snapshot(p_month date,p_scenario jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;actual numeric;debt numeric;unallocated numeric;BEGIN
 r:=public.salary_snapshot_v13(p_month,p_scenario);
 SELECT coalesce(sum(amount_minor),0) INTO actual FROM public.credit_events WHERE user_id=auth.uid() AND kind='repayment' AND NOT cancelled AND event_date>=p_month AND event_date<(p_month+interval '1 month');
 SELECT coalesce(sum(greatest(-balance_minor::numeric,0)),0) INTO debt FROM public.credit_profile_state WHERE user_id=auth.uid();
 SELECT coalesce(sum(e.amount_minor-coalesce((SELECT sum(a.amount_minor) FROM public.credit_applications a WHERE a.event_id=e.id AND a.kind='payment'),0)),0) INTO unallocated FROM public.credit_events e WHERE e.user_id=auth.uid() AND e.kind='repayment' AND NOT e.cancelled;
 RETURN r||jsonb_build_object('repayment_version',14,'credit_reconciliation',jsonb_build_object('scheduled_minor',r->>'card_commitment_minor','allocated_to_month_minor',((r->>'card_commitment_minor')::numeric-(r->>'card_outstanding_minor')::numeric)::text,'remaining_planned_minor',r->>'card_outstanding_minor','actual_paid_this_month_minor',actual::text,'total_debt_minor',debt::text,'unallocated_payment_minor',unallocated::text));
END$$;
REVOKE ALL ON FUNCTION public.salary_snapshot(date,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.salary_snapshot(date,jsonb) TO authenticated;
ALTER FUNCTION public.export_finance() RENAME TO export_finance_v13;
REVOKE ALL ON FUNCTION public.export_finance_v13() FROM public,anon,authenticated;
CREATE FUNCTION public.export_finance() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$BEGIN RETURN jsonb_set(public.export_finance_v13(),'{schema_version}','14');END$$;
REVOKE ALL ON FUNCTION public.export_finance() FROM public,anon;
GRANT EXECUTE ON FUNCTION public.export_finance() TO authenticated;
ALTER FUNCTION public.data_command(uuid,text,jsonb) RENAME TO data_command_v13;
REVOKE ALL ON FUNCTION public.data_command_v13(uuid,text,jsonb) FROM public,anon,authenticated;
CREATE FUNCTION public.data_command(p_key uuid,p_action text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$DECLARE payload jsonb;converted text;BEGIN
 IF auth.uid() IS NULL OR NOT public.is_owner() THEN RAISE EXCEPTION 'Access denied' USING errcode='42501';END IF;
 IF p_action='restore' THEN
  IF p_data->>'payload_text' IS NULL OR octet_length(p_data->>'payload_text')>20000000 OR encode(sha256(convert_to(p_data->>'payload_text','UTF8')),'hex') IS DISTINCT FROM p_data->>'sha256' THEN RAISE EXCEPTION 'Invalid backup checksum or size';END IF;
  payload:=(p_data->>'payload_text')::jsonb;
  IF payload->>'schema_version'='14' THEN converted:=jsonb_set(payload,'{schema_version}','13')::text;p_data:=jsonb_build_object('payload_text',converted,'sha256',encode(sha256(convert_to(converted,'UTF8')),'hex'));END IF;
 END IF;RETURN public.data_command_v13(p_key,p_action,p_data);
END$$;
REVOKE ALL ON FUNCTION public.data_command(uuid,text,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.data_command(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
