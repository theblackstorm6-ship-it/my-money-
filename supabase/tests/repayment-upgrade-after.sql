DO $$BEGIN
 IF (SELECT jsonb_agg(to_jsonb(e)-ARRAY['updated_at','purchase_date','audit_data','allocation_mode'] ORDER BY id) FROM public.credit_events e) IS DISTINCT FROM (SELECT events FROM repayment_upgrade_test.before_data) THEN RAISE EXCEPTION '014 changed historical events';END IF;
 IF (SELECT jsonb_agg(to_jsonb(a)-'created_at' ORDER BY id) FROM public.credit_applications a) IS DISTINCT FROM (SELECT applications FROM repayment_upgrade_test.before_data) THEN RAISE EXCEPTION '014 changed old allocations';END IF;
 IF (SELECT jsonb_agg(to_jsonb(u) ORDER BY id) FROM auth.users u) IS DISTINCT FROM (SELECT users FROM repayment_upgrade_test.before_data) THEN RAISE EXCEPTION '014 changed Auth users';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.credit_events WHERE title='Genuine legacy timestamp' AND created_at='2020-01-02T07:08:09Z' AND updated_at IS NULL AND purchase_date IS NULL) THEN RAISE EXCEPTION 'Legacy timestamps fabricated';END IF;
 RAISE NOTICE 'PASS: 014 retains every legacy event, allocation and Auth row; no historical time fabricated';
END$$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
DO $$DECLARE r jsonb;expected jsonb;actual jsonb;card uuid;BEGIN
 SELECT card_id INTO card FROM public.credit_profiles WHERE user_id=auth.uid();
 r:=public.credit_repayment_state(card,0,'recorded','purchase');
 SELECT jsonb_agg(e.id::text ORDER BY e.created_at DESC,e.id DESC) INTO expected FROM public.credit_events e WHERE e.card_id=card;
 SELECT jsonb_agg(value->>'id' ORDER BY n) INTO actual FROM jsonb_array_elements(r->'events') WITH ORDINALITY a(value,n);
 IF actual<>expected THEN RAISE EXCEPTION 'Stable ID timestamp tie-break is wrong';END IF;
 r:=public.credit_repayment_state(card,0,'effective','purchase');
 IF r#>>'{events,0,title}'<>'Legacy tied creation timestamp' THEN RAISE EXCEPTION 'Financial-date sorting is wrong';END IF;
 RAISE NOTICE 'PASS: legacy timestamp ties use stable descending IDs and effective-date alternative';
END$$;
RESET ROLE;
