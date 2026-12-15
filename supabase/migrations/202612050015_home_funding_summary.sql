-- Read-only presentation totals. No record, balance, allocation or forecast is changed.
-- Apply once after 014. Existing APIs and financial engine definitions remain intact.
BEGIN;
DO $$BEGIN
  IF to_regprocedure('public.credit_repayment_state(uuid,integer,text,text)') IS NULL THEN
    RAISE EXCEPTION 'Apply migration 014 first';
  END IF;
  IF to_regprocedure('public.salary_snapshot_v14(date,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'Migration 015 already installed';
  END IF;
END$$;
ALTER FUNCTION public.salary_snapshot(date,jsonb) RENAME TO salary_snapshot_v14;
REVOKE ALL ON FUNCTION public.salary_snapshot_v14(date,jsonb) FROM public,anon,authenticated;
CREATE FUNCTION public.salary_snapshot(p_month date,p_scenario jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  uid uuid:=auth.uid();s jsonb;a jsonb;row jsonb;cash_credit numeric:=0;
  cash_part numeric;credit numeric;cash_total numeric;debit_total numeric;payments jsonb;
BEGIN
  IF uid IS NULL OR NOT public.is_owner() THEN
    RAISE EXCEPTION 'Access denied' USING errcode='42501';
  END IF;
  s:=public.salary_snapshot_v14(p_month,p_scenario);
  a:=s->'allocation';credit:=(s->>'card_commitment_minor')::numeric;
  -- Attribute only payments allocated to THIS due month, even if paid in another
  -- month. Never use the entire real repayment for each purchase or due month.
  FOR row IN SELECT value FROM jsonb_array_elements(s->'credit_dues') LOOP
    SELECT coalesce(sum(ap.amount_minor),0) INTO cash_part
    FROM public.credit_applications ap
    JOIN public.credit_events e ON e.id=ap.event_id AND e.user_id=ap.user_id
    JOIN public.transactions tx ON tx.id=e.transaction_id AND tx.user_id=uid
    LEFT JOIN public.accounts ac ON ac.id=tx.source_id AND ac.user_id=uid
    WHERE ap.user_id=uid AND e.card_id=(row->>'card_id')::uuid
      AND ap.kind='payment' AND e.kind='repayment' AND NOT e.cancelled
      AND NOT EXISTS(SELECT 1 FROM public.journal_reversals j WHERE j.user_id=uid AND j.original_id=tx.id)
      AND coalesce(e.settlement_channel,CASE WHEN ac.kind='cash' THEN 'cash' ELSE 'debit' END)='cash'
      AND (
        ap.due_id=nullif(row->>'id','')::uuid OR
        (row->>'source'='opening_paid' AND ap.due_id IS NULL
          AND coalesce(ap.due_month,(SELECT opening_due FROM public.credit_profiles WHERE user_id=uid AND card_id=e.card_id))=(row->>'due_date')::date)
      );
    -- Statement credits/refunds can reduce a forecast row. Attribute no more
    -- than its remaining gross plan; never count a refunded amount twice.
    cash_credit:=cash_credit+least(cash_part,greatest((row->>'gross_minor')::numeric,0));
  END LOOP;
  cash_credit:=greatest(least(cash_credit,credit),0);
  cash_total:=(a->>'cash_planned_minor')::numeric+cash_credit;
  -- The existing bank group already includes credit once. Move its credit
  -- portion to Cash/Debit; keep legacy bank commitments within Debit/Visa.
  -- All as-yet-unpaid credit uses the planner's existing Debit default.
  debit_total:=(a->>'debit_planned_minor')::numeric+(a->>'bank_planned_minor')::numeric-cash_credit;
  SELECT coalesce(jsonb_agg(CASE WHEN p.value->>'source'='credit' THEN
    p.value||jsonb_build_object('card_id',e.card_id,'created_at',e.created_at)
    ELSE p.value END ORDER BY p.n),'[]') INTO payments
  FROM jsonb_array_elements(s->'payments') WITH ORDINALITY p(value,n)
  LEFT JOIN public.credit_events e ON e.id=nullif(p.value->>'card_event_id','')::uuid AND e.user_id=uid;
  RETURN s||jsonb_build_object('payments',payments,'home_summary',jsonb_build_object(
    'version',15,'cash_minor',cash_total::text,'debit_minor',debit_total::text,
    'credit_minor',credit::text,'credit_cash_minor',cash_credit::text,
    'credit_debit_minor',(credit-cash_credit)::text,
    'commitments_minor',(cash_total+debit_total)::text,'remaining_minor',s->>'remaining_minor'
  ));
END$$;
REVOKE ALL ON FUNCTION public.salary_snapshot(date,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.salary_snapshot(date,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
