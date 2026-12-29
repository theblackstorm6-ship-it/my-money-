-- Disposable PostgreSQL only. Synthetic financial data, never a production reset.
CREATE OR REPLACE FUNCTION pg_temp.assert_home(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$BEGIN
 IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',label;END IF;RAISE NOTICE 'PASS: %',label;END$$;
CREATE FUNCTION pg_temp.previous_snapshot(day date) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$SELECT public.salary_snapshot_v14(day,NULL)$$;
INSERT INTO auth.users(id) VALUES('15151515-1515-4515-8515-151515151515');
INSERT INTO public.authorized_users VALUES('15151515-1515-4515-8515-151515151515');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','15151515-1515-4515-8515-151515151515',false);
DO $$DECLARE
 card uuid;purchase uuid;due uuid;pay uuid;cashpay uuid;r jsonb;s jsonb;before_s jsonb;info jsonb;payload jsonb;key uuid;tx uuid;
 created timestamptz;effective date;closing text;statement uuid;reversals bigint;apps bigint;
 today date:=(now() AT TIME ZONE 'Africa/Cairo')::date;month date:=date_trunc('month',today)::date;
BEGIN
 card:=(public.salary_command(gen_random_uuid(),'credit_configure',jsonb_build_object('name','Funding test','limit_minor',1000000,'available_minor',1000000,'statement_day',31,'due_day',10,'due_offset',1,'opening_due',today))->>'id')::uuid;
 PERFORM public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',month,'title','Income','kind','income','income_type','salary','amount_minor',200000,'method','cash','due_day',1));
 PERFORM public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',month,'title','Cash item','kind','obligation','amount_minor',10000,'method','cash','payment_channel','cash','due_day',1));
 PERFORM public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',month,'title','Debit item','kind','obligation','amount_minor',20000,'method','cash','payment_channel','debit','due_day',1));
 purchase:=(public.credit_workflow_command(gen_random_uuid(),'purchase',jsonb_build_object('card_id',card,'amount_minor',30000,'title','Credit item','date',month-10,'first_due',today))->>'id')::uuid;
 SELECT id INTO due FROM public.credit_dues WHERE event_id=purchase;
 s:=public.salary_snapshot(month);before_s:=pg_temp.previous_snapshot(month);
 PERFORM pg_temp.assert_home(s-'home_summary'-'payments'-'income_receipt_version'=before_s-'payments','015 preserves all existing forecasts and financial fields');
 PERFORM pg_temp.assert_home(s#>>'{home_summary,cash_minor}'='10000' AND s#>>'{home_summary,debit_minor}'='50000' AND s#>>'{home_summary,credit_minor}'='30000' AND s#>>'{home_summary,remaining_minor}'='140000','Cash + Debit partitions unique commitments; Credit is a subset, not extra spending');
 payload:=jsonb_build_object('card_id',card,'amount_minor',15500,'payment_channel','debit','date',today,'allocations',jsonb_build_array(jsonb_build_object('due_id',due,'amount_minor',15500)));
 r:=public.credit_repayment_preview(payload);pay:=(public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',r->>'token'))->>'id')::uuid;
 SELECT created_at,event_date,transaction_id INTO created,effective,tx FROM public.credit_events WHERE id=pay;
 s:=public.salary_snapshot(month);
 PERFORM pg_temp.assert_home(s#>>'{home_summary,debit_minor}'='50000' AND s->>'remaining_minor'='140000' AND s->>'card_outstanding_minor'='14500','Debit-funded card repayment is counted once and does not deduct salary twice');
 PERFORM pg_temp.assert_home((SELECT count(*) FROM jsonb_array_elements(s->'payments') p WHERE p->>'source'='credit' AND p->>'id'=pay::text)=1,'one real repayment appears once in the monthly history');
 PERFORM pg_temp.assert_home((SELECT p->>'created_at' IS NOT NULL AND p->>'card_id'=card::text FROM jsonb_array_elements(s->'payments') p WHERE p->>'id'=pay::text),'recorded payment exposes genuine creation time and card identity');
 -- Cancelling is confirmed, fingerprinted, atomic, idempotent, and preserves allocation history.
 info:=public.credit_event_details(pay);key:=gen_random_uuid();payload:=jsonb_build_object('event_id',pay,'expected',info->>'fingerprint','confirmed',true);
 SELECT count(*) INTO apps FROM public.credit_applications WHERE event_id=pay;
 BEGIN PERFORM public.credit_workflow_command(gen_random_uuid(),'cancel',payload-'confirmed');RAISE EXCEPTION 'Expected confirmation rejection';EXCEPTION WHEN OTHERS THEN IF sqlerrm='Expected confirmation rejection' THEN RAISE;END IF;PERFORM pg_temp.assert_home(sqlerrm='CW_CONFIRM','cancellation requires explicit confirmation');END;
 r:=public.credit_workflow_command(key,'cancel',payload);
 PERFORM public.credit_workflow_command(key,'cancel',payload);
 PERFORM pg_temp.assert_home((SELECT count(*)=1 FROM public.journal_reversals WHERE original_id=tx),'retry creates exactly one journal reversal');
 PERFORM pg_temp.assert_home((SELECT cancelled AND created_at=created AND event_date=effective FROM public.credit_events WHERE id=pay) AND (SELECT count(*)=apps FROM public.credit_applications WHERE event_id=pay),'cancellation preserves original timestamps and linked allocation audit rows');
 s:=public.salary_snapshot(month);
 PERFORM pg_temp.assert_home(s->>'card_outstanding_minor'='30000' AND s->>'remaining_minor'='140000' AND (SELECT balance_minor::numeric=-30000 FROM public.account_balances WHERE id=card),'cancellation reopens purchase balance and restores debt without double salary deduction');
 BEGIN PERFORM public.credit_workflow_command(gen_random_uuid(),'cancel',payload);RAISE EXCEPTION 'Expected second cancellation rejection';EXCEPTION WHEN OTHERS THEN IF sqlerrm='Expected second cancellation rejection' THEN RAISE;END IF;PERFORM pg_temp.assert_home(sqlerrm='CW_UNAVAILABLE','second cancellation with a new key is refused');END;
 -- Cash repayment in a different financial month still belongs to this due month.
 payload:=jsonb_build_object('card_id',card,'amount_minor',5000,'payment_channel','cash','date',month-1,'allocations',jsonb_build_array(jsonb_build_object('due_id',due,'amount_minor',5000)));
 r:=public.credit_repayment_preview(payload);cashpay:=(public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',r->>'token'))->>'id')::uuid;
 s:=public.salary_snapshot(month);
 PERFORM pg_temp.assert_home(s#>>'{home_summary,cash_minor}'='15000' AND s#>>'{home_summary,debit_minor}'='45000' AND s#>>'{home_summary,commitments_minor}'='60000','cross-month Cash allocations move only their assigned share from Debit to Cash');
 payload:=jsonb_build_object('card_id',card,'amount_minor',1000,'payment_channel','cash','date',today,'allocations','[]'::jsonb);
 r:=public.credit_repayment_preview(payload);PERFORM public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',r->>'token'));
 s:=public.salary_snapshot(month);
 PERFORM pg_temp.assert_home(s#>>'{home_summary,cash_minor}'='15000' AND s->>'card_commitment_minor'='30000','unallocated actual payment does not silently change planned funding or scheduled dues');
 info:=public.credit_event_details(purchase);
 PERFORM public.credit_workflow_command(gen_random_uuid(),'refund',jsonb_build_object('event_id',purchase,'expected',info->>'fingerprint','amount_minor',2000,'date',today));
 s:=public.salary_snapshot(month);
 PERFORM pg_temp.assert_home((s#>>'{home_summary,cash_minor}')::numeric+(s#>>'{home_summary,debit_minor}')::numeric=(s#>>'{allocation,total_planned_minor}')::numeric AND (s#>>'{home_summary,credit_minor}')::numeric=(s->>'card_commitment_minor')::numeric,'refund keeps funding and monthly commitment reconciliation consistent');
 -- A closed bank statement is an immutable reference, not a value to rewrite.
 r:=public.credit_workflow_command(gen_random_uuid(),'statement',jsonb_build_object('card_id',card,'start_date',month-interval '1 month','end_date',today,'due_date',today+10,'amount_minor',24000));
 statement:=(r->>'id')::uuid;SELECT closing_minor INTO closing FROM public.card_statements WHERE id=statement;
 payload:=jsonb_build_object('card_id',card,'amount_minor',2000,'payment_channel','debit','date',today,'allocations',jsonb_build_array(jsonb_build_object('due_id',due,'amount_minor',2000)));
 r:=public.credit_repayment_preview(payload);pay:=(public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',r->>'token'))->>'id')::uuid;
 info:=public.credit_event_details(pay);
 PERFORM public.credit_workflow_command(gen_random_uuid(),'cancel',jsonb_build_object('event_id',pay,'expected',info->>'fingerprint','confirmed',true));
 PERFORM pg_temp.assert_home((SELECT closing_minor=closing FROM public.card_statements WHERE id=statement),'closed statement original balance remains intact after repayment cancellation');
 s:=public.salary_snapshot(month);
 PERFORM pg_temp.assert_home(s->>'remaining_minor'=pg_temp.previous_snapshot(month)->>'remaining_minor' AND s#>>'{home_summary,commitments_minor}'=s#>>'{allocation,total_planned_minor}','closed statement forecasts stay on existing approved engine');

END$$;
RESET ROLE;
SELECT public.assert_financial_integrity('15151515-1515-4515-8515-151515151515');
-- API surface remains private and stable/read-only.
SELECT pg_temp.assert_home(NOT has_function_privilege('anon','public.salary_snapshot(date,jsonb)','EXECUTE') AND NOT has_function_privilege('authenticated','public.salary_snapshot_v14(date,jsonb)','EXECUTE'),'public/anonymous/internal access remains denied');
