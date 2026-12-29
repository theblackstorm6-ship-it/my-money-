-- Optional private diagnostic. Read-only; no record is changed or classified as erroneous.
-- Refuses ambiguous projects with more than one authorized owner. No UUID editing required.
BEGIN TRANSACTION READ ONLY;
DO $$BEGIN
 IF (SELECT count(*) FROM public.authorized_users)<>1 THEN
  RAISE EXCEPTION 'This diagnostic requires exactly one authorized owner; no changes made';
 END IF;
END$$;
SELECT e.id,e.card_id,c.name AS card_name,e.title,e.amount_minor,e.event_date,
 e.created_at,e.updated_at,e.cancelled,e.settlement_channel,e.transaction_id,
 EXISTS(SELECT 1 FROM public.journal_reversals j WHERE j.user_id=e.user_id AND j.original_id=e.transaction_id) AS journal_reversed,
 coalesce((SELECT sum(a.amount_minor) FROM public.credit_applications a WHERE a.user_id=e.user_id AND a.event_id=e.id AND a.kind='payment'),0) AS allocated_minor,
 e.amount_minor-coalesce((SELECT sum(a.amount_minor) FROM public.credit_applications a WHERE a.user_id=e.user_id AND a.event_id=e.id AND a.kind='payment'),0) AS unallocated_minor,
 (SELECT jsonb_agg(jsonb_build_object('due_id',a.due_id,'due_date',coalesce(d.due_date,a.due_month),'amount_minor',a.amount_minor))
  FROM public.credit_applications a LEFT JOIN public.credit_dues d ON d.id=a.due_id AND d.user_id=e.user_id
  WHERE a.user_id=e.user_id AND a.event_id=e.id AND a.kind='payment') AS allocations,
 count(*) FILTER(WHERE NOT e.cancelled) OVER(PARTITION BY e.card_id,e.amount_minor,e.event_date) AS same_amount_date_count
FROM public.credit_events e JOIN public.accounts c ON c.id=e.card_id AND c.user_id=e.user_id
WHERE e.user_id=(SELECT user_id FROM public.authorized_users) AND e.kind='repayment'
 AND e.event_date>=date_trunc('month',now() AT TIME ZONE 'Africa/Cairo')::date
 AND e.event_date<(date_trunc('month',now() AT TIME ZONE 'Africa/Cairo')+interval '1 month')::date
ORDER BY e.created_at DESC,e.id DESC;
ROLLBACK;
