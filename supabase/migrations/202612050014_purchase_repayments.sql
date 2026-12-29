-- Additive credit allocations. Review and apply manually after 013. No financial reset.
BEGIN;
DO $$BEGIN
 IF to_regprocedure('public.recurring_edit_preview(jsonb)') IS NULL THEN RAISE EXCEPTION 'Apply migration 013 first';END IF;
 IF to_regprocedure('public.credit_repayment_state(uuid,integer,text,text)') IS NOT NULL THEN RAISE EXCEPTION 'Migration 014 already installed';END IF;
 IF encode(sha256(convert_to(coalesce((SELECT prosrc FROM pg_proc WHERE oid=to_regprocedure('public.salary_snapshot_v6(date,jsonb)')),''),'UTF8')),'hex')<>'e5454827c67f9ffa775378d264120c029e80ad14d344b7f30d681cfee107a78a' THEN RAISE EXCEPTION 'Forecast engine differs from approved migration source; review required, no changes made';END IF;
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
  IF e.id IS NULL AND day<d.event_date THEN RAISE EXCEPTION 'PA_BEFORE_PURCHASE';END IF;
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

-- Keep the existing snapshot engine; only distinguish unallocated actual repayments
-- from issuer refunds/credits. Unassigned money must not silently discount planned expenses.
create or replace function public.salary_snapshot_v6(p_month date,p_scenario jsonb default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();today date:=(now() at time zone 'Africa/Cairo')::date;items jsonb;item jsonb;allrows jsonb:='[]';rows jsonb:='[]';row jsonb;profiles jsonb;payments jsonb;notifications jsonb:='[]';overdue jsonb:='[]';effects jsonb:='[]';income numeric:=0;estimated numeric:=0;essential numeric:=0;optional numeric:=0;cards numeric:=0;outstanding numeric:=0;overdue_total numeric:=0;buffer numeric;legacy_due numeric:=0;legacy_receive numeric:=0;earliest date;m date;d date;first_due date;part bigint;amount bigint;periods int;i int;pool numeric;take numeric;gross numeric;remain numeric;cash_sim numeric:=0;profile public.credit_profiles%rowtype;w public.salary_wishlist%rowtype;sim jsonb;scenario_month date;unconfigured numeric;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 items:=public.salary_occurrences(p_month);
 for item in select * from jsonb_array_elements(items) loop
  if item->>'kind'='income' then estimated:=estimated+(item->>'amount_minor')::numeric;income:=income+(item->>'effective_income_minor')::numeric;
  elsif item->>'method'='cash' then
   if (item->>'essential')::boolean and item->>'kind'<>'optional' then essential:=essential+(item->>'effective_cash_minor')::numeric;else optional:=optional+(item->>'effective_cash_minor')::numeric;end if;
  end if;
 end loop;
 select coalesce(sum(s.amount_minor) filter(where direction='pay'),0),coalesce(sum(s.amount_minor) filter(where direction='receive'),0) into legacy_due,legacy_receive from public.schedule_balances s where s.user_id=uid and not exists(select 1 from public.credit_events ce where ce.user_id=uid and ce.legacy_obligation_id=s.obligation_id and not ce.cancelled) and date_trunc('month',s.due_date)::date=p_month;
 essential:=essential+legacy_due;income:=income+legacy_receive;estimated:=estimated+legacy_receive;
 select coalesce(buffer_minor,0) into buffer from public.salary_preferences where user_id=uid;buffer:=coalesce(buffer,0);
 select coalesce(sum(greatest(-b.balance_minor::numeric,0)),0) into unconfigured from public.account_balances b where b.user_id=uid and b.kind='credit_card' and not exists(select 1 from public.credit_profiles cp where cp.card_id=b.id);
 -- Actual due schedules + opening debt. Paid amounts remain commitments in their original month.
 for profile in select * from public.credit_profiles where user_id=uid loop
  for row in select jsonb_build_object('card_id',profile.card_id,'title',s.title,'due_date',s.due_date,'gross_minor',s.gross_minor,'remaining_minor',s.remaining_minor,'source','posted','id',s.id,'event_id',s.event_id) from public.credit_due_state s where s.user_id=uid and s.card_id=profile.card_id and not s.cancelled loop allrows:=allrows||jsonb_build_array(row);end loop;
  select unallocated_remaining_minor::bigint into amount from public.credit_profile_state where card_id=profile.card_id;
  if amount>0 then allrows:=allrows||jsonb_build_array(jsonb_build_object('card_id',profile.card_id,'title','دين افتتاحي غير موزع','due_date',profile.opening_due,'gross_minor',amount::text,'remaining_minor',amount::text,'source','opening'));end if;
  for row in select jsonb_build_object('card_id',profile.card_id,'title','سداد دين افتتاحي','due_date',coalesce(a.due_month,profile.opening_due),'gross_minor',sum(a.amount_minor)::text,'remaining_minor','0','source','opening_paid') from public.credit_applications a join public.credit_events e on e.id=a.event_id where e.user_id=uid and e.card_id=profile.card_id and not e.cancelled and a.due_id is null and a.kind='payment' group by a.due_month loop allrows:=allrows||jsonb_build_array(row);end loop;
 end loop;
 -- Future planning is projected, never materialized with a New Month action.
 select min(effective_from) into earliest from public.salary_rules where user_id=uid;
 if earliest is not null then
  for m in select generate_series(greatest(earliest,(p_month-interval '123 months')::date),p_month,'1 month')::date loop
   for item in select * from jsonb_array_elements(public.salary_occurrences(m)) loop
    if item->>'kind'='income' or item->>'method'='cash' or (item->>'remaining_minor')::numeric<=0 then continue;end if;
    select * into profile from public.credit_profiles where card_id=(item->>'card_id')::uuid and user_id=uid;if not found then continue;end if;
    first_due:=public.billing_date((item->>'due_date')::date,profile.statement_day,profile.due_day,profile.due_offset);
    periods:=case when item->>'method'='credit' then (item->>'periods')::int else 1 end;amount:=(item->>'remaining_minor')::bigint;
    for i in 1..periods loop
     d:=(date_trunc('month',first_due)+make_interval(months=>i-1))::date;d:=d+least(extract(day from first_due)::int,extract(day from d+interval '1 month - 1 day')::int)-1;
     part:=case when i=periods then amount-(amount/periods)*(periods-1) else amount/periods end;
     if part>0 then allrows:=allrows||jsonb_build_array(jsonb_build_object('card_id',profile.card_id,'title',item->>'title','due_date',d,'gross_minor',part::text,'remaining_minor',part::text,'source','planned','plan_month',m,'series_id',item->>'series_id'));end if;
    end loop;
   end loop;
  end loop;
 end if;
 if p_scenario is not null then
  select * into w from public.salary_wishlist where id=(p_scenario->>'wishlist_id')::uuid and user_id=uid;
  if not found or w.approved_series_id is not null then raise exception 'Choose an unapproved wishlist item';end if;
  scenario_month:=coalesce((p_scenario->>'month')::date,p_month);amount:=coalesce((p_scenario->>'amount_minor')::bigint,w.amount_minor);periods:=coalesce((p_scenario->>'periods')::int,w.periods);
  if amount not between 1 and 1000000000000 or periods not between 1 and 120 or amount<periods or extract(day from scenario_month)<>1 then raise exception 'Invalid scenario';end if;
  if coalesce(p_scenario->>'method',w.method)='cash' then
   if scenario_month=p_month then cash_sim:=amount;end if;
   effects:=jsonb_build_array(jsonb_build_object('month',scenario_month,'amount_minor',amount::text));
  else
   select * into profile from public.credit_profiles where card_id=coalesce((p_scenario->>'card_id')::uuid,w.card_id) and user_id=uid;if not found then raise exception 'Card configuration required';end if;
   first_due:=coalesce((p_scenario->>'first_due')::date,public.billing_date(scenario_month,profile.statement_day,profile.due_day,profile.due_offset));
   if coalesce(p_scenario->>'method',w.method)='visa' then periods:=1;end if;
   for i in 1..periods loop
    d:=(date_trunc('month',first_due)+make_interval(months=>i-1))::date;d:=d+least(extract(day from first_due)::int,extract(day from d+interval '1 month - 1 day')::int)-1;part:=case when i=periods then amount-(amount/periods)*(periods-1) else amount/periods end;
    allrows:=allrows||jsonb_build_array(jsonb_build_object('card_id',profile.card_id,'title',w.title,'due_date',d,'gross_minor',part::text,'remaining_minor',part::text,'source','scenario'));
    effects:=effects||jsonb_build_array(jsonb_build_object('month',date_trunc('month',d)::date,'amount_minor',part::text));
   end loop;
  end if;
 end if;
 -- Issuer refunds/credits offset future unpaid card dues, not cash or salary income.
 for profile in select * from public.credit_profiles where user_id=uid loop
  select greatest(coalesce((select sum(remaining_minor::numeric) from public.credit_due_state where card_id=profile.card_id and not cancelled),0)+(select unallocated_remaining_minor::numeric from public.credit_profile_state where card_id=profile.card_id)+(select balance_minor::numeric from public.account_balances where id=profile.card_id)-coalesce((select sum(ce.amount_minor-coalesce((select sum(ca.amount_minor) from public.credit_applications ca where ca.event_id=ce.id and ca.kind='payment'),0)) from public.credit_events ce where ce.user_id=uid and ce.card_id=profile.card_id and ce.kind='repayment' and not ce.cancelled),0),0) into pool;
  for row in select value from jsonb_array_elements(allrows) where value->>'card_id'=profile.card_id::text order by (value->>'due_date')::date,value->>'source',value->>'id' loop
   gross:=(row->>'gross_minor')::numeric;remain:=(row->>'remaining_minor')::numeric;take:=least(pool,remain);pool:=pool-take;gross:=gross-take;remain:=remain-take;
   row:=row||jsonb_build_object('gross_minor',gross::text,'remaining_minor',remain::text,'issuer_credit_minor',take::text);
   if date_trunc('month',(row->>'due_date')::date)::date=p_month then cards:=cards+gross;outstanding:=outstanding+remain;rows:=rows||jsonb_build_array(row);end if;
   if (row->>'due_date')::date<today and remain>0 then overdue:=overdue||jsonb_build_array(row||jsonb_build_object('type','credit'));overdue_total:=overdue_total+remain;end if;
   if (row->>'due_date')::date between today and today+7 and remain>0 then notifications:=notifications||jsonb_build_array(row||jsonb_build_object('type','credit'));end if;
  end loop;
 end loop;
 if earliest is not null then
  for m in select generate_series(earliest,date_trunc('month',today),'1 month')::date loop
   for item in select * from jsonb_array_elements(public.salary_occurrences(m)) loop
    if item->>'kind'='income' or item->>'method'<>'cash' or (item->>'remaining_minor')::numeric<=0 then continue;end if;
    if (item->>'due_date')::date<today then overdue:=overdue||jsonb_build_array(item||jsonb_build_object('type','budget'));overdue_total:=overdue_total+(item->>'remaining_minor')::numeric;
    elsif (item->>'due_date')::date<=today+7 then notifications:=notifications||jsonb_build_array(item||jsonb_build_object('type','budget'));end if;
   end loop;
  end loop;
 end if;
 for row in select to_jsonb(s) from public.schedule_balances s where s.user_id=uid and not exists(select 1 from public.credit_events ce where ce.user_id=uid and ce.legacy_obligation_id=s.obligation_id and not ce.cancelled) and direction='pay' and remaining_minor::numeric>0 and due_date<=today+7 loop
  if (row->>'due_date')::date<today then overdue:=overdue||jsonb_build_array(row||jsonb_build_object('type','legacy_schedule'));overdue_total:=overdue_total+(row->>'remaining_minor')::numeric;else notifications:=notifications||jsonb_build_array(row||jsonb_build_object('type','legacy_schedule'));end if;
 end loop;
 select coalesce(jsonb_agg(to_jsonb(s)),'[]') into profiles from public.credit_profile_state s where s.user_id=uid;
 select coalesce(jsonb_agg(x),'[]') into payments from (
  select to_jsonb(p)||jsonb_build_object('reversed',j.original_id is not null or p.voided or coalesce(c.cancelled,false),'title',p.snapshot->>'title','source','salary') x from public.salary_payments p left join public.journal_reversals j on j.original_id=p.transaction_id left join public.credit_events c on c.id=p.card_event_id where p.user_id=uid and p.month=p_month
  union all select jsonb_build_object('id',e.id,'title',p.title,'amount_minor',e.amount_minor::text,'transaction_id',e.transaction_id,'reversed',j.original_id is not null,'source','legacy') from public.plan_events e join public.plan_items p on p.id=e.item_id left join public.journal_reversals j on j.original_id=e.transaction_id where e.user_id=uid and p.month=p_month and e.action in('spend','receive')
  union all select jsonb_build_object('id',p.id,'title',o.title,'amount_minor',p.amount_minor::text,'transaction_id',p.transaction_id,'reversed',j.original_id is not null,'source','legacy') from public.obligation_payments p join public.payment_schedules s on s.id=p.schedule_id join public.obligations o on o.id=s.obligation_id left join public.journal_reversals j on j.original_id=p.transaction_id where p.user_id=uid and date_trunc('month',s.due_date)::date=p_month
  union all select jsonb_build_object('id',e.id,'title','سداد بطاقة: '||a.name,'amount_minor',sum(ap.amount_minor)::text,'transaction_id',e.transaction_id,'reversed',e.cancelled,'source','credit')
  from public.credit_events e join public.accounts a on a.id=e.card_id join public.credit_applications ap on ap.event_id=e.id left join public.credit_dues d on d.id=ap.due_id where e.user_id=uid and e.kind='repayment' and ap.kind='payment' and date_trunc('month',coalesce(d.due_date,ap.due_month))::date=p_month group by e.id,a.name
 )x;
 return jsonb_build_object('month',p_month,'estimated_income_minor',estimated::text,'effective_income_minor',income::text,'essential_minor',essential::text,'optional_minor',(optional+cash_sim)::text,'card_commitment_minor',cards::text,'card_outstanding_minor',outstanding::text,'remaining_minor',(income-essential-optional-cash_sim-cards)::text,'safe_minor',case when unconfigured>0 then null else (income-essential-optional-cash_sim-cards-buffer)::text end,'buffer_minor',buffer::text,'unconfigured_card_minor',unconfigured::text,'overdue_minor',overdue_total::text,'items',items,'credit_dues',rows,'profiles',profiles,'payments',payments,'overdue',overdue,'notifications',notifications,'scenario_effects',effects,'unlinked_credit_events',coalesce((select jsonb_agg(to_jsonb(ce)) from (select e.* from public.credit_events e where e.user_id=uid and e.kind in('purchase','installment') and not e.cancelled and not exists(select 1 from public.salary_payments sp where sp.card_event_id=e.id and not sp.voided) order by e.created_at desc limit 100) ce),'[]'::jsonb),'existing_installments',coalesce((select jsonb_agg(to_jsonb(o)) from public.obligation_balances o where o.user_id=uid and o.kind='installment' and o.outstanding_minor::numeric>0),'[]'::jsonb),'legacy_schedules',coalesce((select jsonb_agg(to_jsonb(s)) from public.schedule_balances s where s.user_id=uid and not exists(select 1 from public.credit_events ce where ce.user_id=uid and ce.legacy_obligation_id=s.obligation_id and not ce.cancelled) and date_trunc('month',s.due_date)::date=p_month),'[]'::jsonb));
end$$;
REVOKE ALL ON FUNCTION public.salary_snapshot_v6(date,jsonb) FROM public,anon,authenticated;
-- Windows SQL Editor pastes can preserve CRLF inside dollar-quoted function bodies.
-- Keep the exact original input guard above and the exact LF readiness hash below.
-- Only the two byte-for-byte reviewed encodings of this new 014 body are permitted.
DO $canonical$
DECLARE target oid:=to_regprocedure('public.salary_snapshot_v6(date,jsonb)');body text;canonical text;definition text;digest text;metadata jsonb;after_metadata jsonb;
BEGIN
 SELECT prosrc,(to_jsonb(p)-ARRAY['prosrc','proargdefaults'])||jsonb_build_object('argument_defaults',pg_get_expr(proargdefaults,0)) INTO body,metadata FROM pg_proc p WHERE p.oid=target;
 digest:=encode(sha256(convert_to(body,'UTF8')),'hex');
 IF digest='3eb8de2333d999bde2279e5534a57ccf37ede920afbcbd10f1ac1d6f3bc11272' THEN RETURN;END IF;
 IF digest<>'732501d887771069982d7d6b35814c28cb83d7e3b3e42b6ef38e157d03f3959d' THEN RAISE EXCEPTION 'Unexpected migration 014 forecast body; migration rolled back';END IF;
 canonical:=replace(body,chr(13)||chr(10),chr(10));
 IF encode(sha256(convert_to(canonical,'UTF8')),'hex')<>'3eb8de2333d999bde2279e5534a57ccf37ede920afbcbd10f1ac1d6f3bc11272' THEN RAISE EXCEPTION 'Exact forecast hash verification failed; migration rolled back';END IF;
 definition:=pg_get_functiondef(target);
 IF length(definition)-length(replace(definition,body,''))<>length(body) THEN RAISE EXCEPTION 'Cannot identify forecast body; migration rolled back';END IF;
 EXECUTE replace(definition,body,canonical);
 SELECT (to_jsonb(p)-ARRAY['prosrc','proargdefaults'])||jsonb_build_object('argument_defaults',pg_get_expr(proargdefaults,0)) INTO after_metadata FROM pg_proc p WHERE p.oid=target;
 IF metadata IS DISTINCT FROM after_metadata OR (SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') FROM pg_proc WHERE oid=target) IS DISTINCT FROM '3eb8de2333d999bde2279e5534a57ccf37ede920afbcbd10f1ac1d6f3bc11272' THEN RAISE EXCEPTION 'Forecast metadata or hash changed unexpectedly; migration rolled back';END IF;
END
$canonical$;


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
