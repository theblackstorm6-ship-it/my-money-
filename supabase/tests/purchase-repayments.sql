-- All fixtures are disposable. Real PostgreSQL cross-row / transaction tests.
INSERT INTO auth.users(id) VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd'),('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
INSERT INTO public.authorized_users VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
CREATE FUNCTION pg_temp.assert_pa(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',label;END IF;RAISE NOTICE 'PASS: %',label;END$$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',false);
DO $$
#variable_conflict use_variable
DECLARE card uuid;a uuid;b uuid;inst uuid;due_a uuid;due_b uuid;due_i uuid;due_future uuid;r jsonb;p jsonb;payload jsonb;key uuid;payment uuid;unallocated uuid;month date:=date_trunc('month',now() AT TIME ZONE 'Africa/Cairo')::date;today date:=(now() AT TIME ZONE 'Africa/Cairo')::date;n bigint;original_created timestamptz;statement uuid;exported jsonb;txt text;BEGIN
 card:=(public.salary_command(gen_random_uuid(),'credit_configure',jsonb_build_object('name','Per purchase test','limit_minor',1000000,'available_minor',1000000,'statement_day',31,'due_day',10,'due_offset',1,'opening_due',today))->>'id')::uuid;
 PERFORM pg_temp.assert_pa(jsonb_array_length(public.credit_repayment_state(card)->'targets')=0,'empty and legacy state contains no fictional purchases');
 a:=(public.credit_workflow_command(gen_random_uuid(),'purchase',jsonb_build_object('card_id',card,'title','First purchase','amount_minor',10000,'date',today-5,'first_due',today))->>'id')::uuid;
 b:=(public.credit_workflow_command(gen_random_uuid(),'purchase',jsonb_build_object('card_id',card,'title','Second purchase','amount_minor',20000,'date',today-4,'first_due',today))->>'id')::uuid;
 inst:=(public.credit_workflow_command(gen_random_uuid(),'installment',jsonb_build_object('card_id',card,'title','Installments','amount_minor',12000,'fee_minor',300,'interest_minor',300,'periods',3,'first_due',today,'date',today-3))->>'id')::uuid;
 SELECT id INTO due_a FROM public.credit_dues WHERE event_id=a;SELECT id INTO due_b FROM public.credit_dues WHERE event_id=b;
 SELECT id INTO due_i FROM public.credit_dues WHERE event_id=inst AND sequence=1;SELECT id INTO due_future FROM public.credit_dues WHERE event_id=inst AND sequence=2;
 statement:=(public.credit_workflow_command(gen_random_uuid(),'statement',jsonb_build_object('card_id',card,'amount_minor',42600,'minimum_minor',1000,'start_date',today-30,'end_date',today-1,'due_date',today+10))->>'id')::uuid;
 payload:=jsonb_build_object('card_id',card,'amount_minor',5000,'date',today,'payment_channel','debit','notes','Partial second purchase','allocations',jsonb_build_array(jsonb_build_object('due_id',due_b,'amount_minor',5000)));
 p:=public.credit_repayment_preview(payload);key:=gen_random_uuid();SELECT count(*) INTO n FROM public.transactions;
 r:=public.credit_repayment_command(key,'repay',payload||jsonb_build_object('expected',p->>'token'));payment:=(r->>'id')::uuid;
 PERFORM pg_temp.assert_pa(public.credit_repayment_command(key,'repay',payload||jsonb_build_object('expected',p->>'token'))=r AND (SELECT count(*) FROM public.transactions)=n+1,'retry posts one real repayment and one journal only');
 PERFORM pg_temp.assert_pa((SELECT paid_minor FROM public.credit_due_state WHERE id=due_a)='0' AND (SELECT paid_minor FROM public.credit_due_state WHERE id=due_b)='5000','selected purchase paid partially without FIFO stealing allocation');
 PERFORM pg_temp.assert_pa((SELECT remaining_minor FROM public.credit_due_state WHERE id=due_b)='15000','partial purchase remaining persists on fresh read');
 payload:=jsonb_build_object('card_id',card,'amount_minor',15000,'date',today,'allocations',jsonb_build_array(jsonb_build_object('due_id',due_a,'amount_minor',10000),jsonb_build_object('due_id',due_b,'amount_minor',5000)));
 p:=public.credit_repayment_preview(payload);SELECT count(*) INTO n FROM public.transactions;r:=public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',p->>'token'));
 PERFORM pg_temp.assert_pa((SELECT count(*) FROM public.transactions)=n+1 AND (SELECT count(*) FROM public.credit_applications WHERE event_id=(r->>'id')::uuid)=2,'several purchases share one bank repayment');
 PERFORM pg_temp.assert_pa((SELECT remaining_minor FROM public.credit_due_state WHERE id=due_a)='0','one purchase fully settled');
 FOR n IN 1..2 LOOP
  payload:=jsonb_build_object('card_id',card,'amount_minor',CASE n WHEN 1 THEN 6000 ELSE 4000 END,'date',today,'allocations',jsonb_build_array(jsonb_build_object('due_id',due_b,'amount_minor',CASE n WHEN 1 THEN 6000 ELSE 4000 END)));
  p:=public.credit_repayment_preview(payload);PERFORM public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',p->>'token'));
 END LOOP;
 PERFORM pg_temp.assert_pa((SELECT remaining_minor FROM public.credit_due_state WHERE id=due_b)='0' AND (SELECT paid_minor FROM public.credit_due_state WHERE id=due_b)='20000','multiple partial payments settle same purchase exactly');
 payload:=jsonb_build_object('card_id',card,'amount_minor',4200,'date',today,'allocations',jsonb_build_array(jsonb_build_object('due_id',due_i,'amount_minor',4200)));
 p:=public.credit_repayment_preview(payload);PERFORM public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',p->>'token'));
 PERFORM pg_temp.assert_pa((SELECT remaining_minor FROM public.credit_due_state WHERE id=due_i)='0' AND (SELECT sum(remaining_minor::numeric) FROM public.credit_due_state WHERE event_id=inst)=8400,'current installment only paid; future installments and exact fees remain');
 payload:=jsonb_build_object('card_id',card,'amount_minor',1000,'date',today,'allocations','[]'::jsonb);p:=public.credit_repayment_preview(payload);r:=public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',p->>'token'));unallocated:=(r->>'id')::uuid;
 PERFORM pg_temp.assert_pa(public.credit_repayment_state(card)->>'unallocated_minor'='1000','real unallocated card repayment explicitly reported');
 payload:=jsonb_build_object('card_id',card,'payment_id',unallocated,'amount_minor',500,'allocations',jsonb_build_array(jsonb_build_object('due_id',due_future,'amount_minor',500)));p:=public.credit_repayment_preview(payload);SELECT count(*) INTO n FROM public.transactions;
 key:=gen_random_uuid();r:=public.credit_repayment_command(key,'allocate',payload||jsonb_build_object('expected',p->>'token'));
 PERFORM pg_temp.assert_pa(public.credit_repayment_command(key,'allocate',payload||jsonb_build_object('expected',p->>'token'))=r AND (SELECT count(*) FROM public.transactions)=n AND public.credit_repayment_state(card)->>'unallocated_minor'='500','allocate existing money without a fictitious second payment; retry safe');
 BEGIN PERFORM public.credit_repayment_preview(jsonb_build_object('card_id',card,'amount_minor',4000,'allocations',jsonb_build_array(jsonb_build_object('due_id',due_future,'amount_minor',4000))));RAISE EXCEPTION 'Expected over-allocation failure';EXCEPTION WHEN OTHERS THEN IF sqlerrm='Expected over-allocation failure' THEN RAISE;END IF;PERFORM pg_temp.assert_pa(sqlerrm='CW_ALLOCATION','overpayment against a specific due rejected');END;
 BEGIN PERFORM public.credit_repayment_preview(jsonb_build_object('card_id',card,'amount_minor',999999,'allocations','[]'::jsonb));RAISE EXCEPTION 'Expected card overpayment failure';EXCEPTION WHEN OTHERS THEN IF sqlerrm='Expected card overpayment failure' THEN RAISE;END IF;PERFORM pg_temp.assert_pa(sqlerrm='Payment exceeds outstanding debt','card debt cap enforced');END;
 BEGIN PERFORM public.credit_repayment_preview(jsonb_build_object('card_id',card,'amount_minor',100,'allocations',jsonb_build_array(jsonb_build_object('due_id',due_future,'amount_minor',50),jsonb_build_object('due_id',due_future,'amount_minor',50))));RAISE EXCEPTION 'Expected duplicate due failure';EXCEPTION WHEN OTHERS THEN IF sqlerrm='Expected duplicate due failure' THEN RAISE;END IF;PERFORM pg_temp.assert_pa(sqlerrm='CW_ALLOCATION','duplicate due IDs rejected atomically');END;
 -- Current-state fingerprint prevents replaying a preview after another payment.
 payload:=jsonb_build_object('card_id',card,'amount_minor',100,'date',today,'allocations',jsonb_build_array(jsonb_build_object('due_id',due_future,'amount_minor',100)));p:=public.credit_repayment_preview(payload);
 r:=public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',p->>'token'));SELECT count(*) INTO n FROM public.transactions;
 BEGIN PERFORM public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',p->>'token'));RAISE EXCEPTION 'Expected stale failure';EXCEPTION WHEN OTHERS THEN IF sqlerrm='Expected stale failure' THEN RAISE;END IF;PERFORM pg_temp.assert_pa(sqlerrm='CW_STALE','concurrent stale preview rejected');END;
 PERFORM pg_temp.assert_pa((SELECT count(*) FROM public.transactions)=n,'failed request leaves no partial posting');
 p:=public.credit_event_details(inst);PERFORM public.credit_workflow_command(gen_random_uuid(),'refund',jsonb_build_object('event_id',inst,'expected',p->>'fingerprint','amount_minor',200,'date',today));
 PERFORM pg_temp.assert_pa((SELECT closing_minor FROM public.card_statements WHERE id=statement)='42600','refund preserves closed bank statement amount');
 p:=public.credit_event_details(payment);
 BEGIN PERFORM public.credit_workflow_command(gen_random_uuid(),'edit',jsonb_build_object('event_id',payment,'expected',p->>'fingerprint','amount_minor',4999,'date',today,'title','Wrong'));RAISE EXCEPTION 'Expected correction guard';EXCEPTION WHEN OTHERS THEN IF sqlerrm='Expected correction guard' THEN RAISE;END IF;PERFORM pg_temp.assert_pa(sqlerrm='PA_PAYMENT_CORRECTION','allocated payment corrections cannot silently redistribute history');END;
 SELECT created_at INTO original_created FROM public.credit_events WHERE id=b;
 p:=public.credit_event_details(b);PERFORM public.credit_workflow_command(gen_random_uuid(),'edit',jsonb_build_object('event_id',b,'expected',p->>'fingerprint','amount_minor',20000,'title','Updated description','date',today-4,'notes','New note'));
 PERFORM pg_temp.assert_pa((SELECT created_at=original_created AND updated_at IS NOT NULL AND purchase_date=today-4 FROM public.credit_events WHERE id=b) AND EXISTS(SELECT 1 FROM public.credit_events WHERE reference_id=b AND audit_data IS NOT NULL),'creation and purchase dates retained; update timestamp and correction audit recorded');
 p:=public.salary_snapshot(month);PERFORM pg_temp.assert_pa(p#>>'{credit_reconciliation,actual_paid_this_month_minor}'='35300' AND (p#>>'{credit_reconciliation,scheduled_minor}')::numeric=(p#>>'{credit_reconciliation,allocated_to_month_minor}')::numeric+(p#>>'{credit_reconciliation,remaining_planned_minor}')::numeric,'dashboard separates actual payment month from due allocations and reconciles');
 PERFORM pg_temp.assert_pa(NOT EXISTS(SELECT 1 FROM public.transactions t JOIN public.ledger_entries le ON le.transaction_id=t.id GROUP BY t.id HAVING sum(le.amount_minor)<>0),'all financial journals balance');
 PERFORM pg_temp.assert_pa(NOT EXISTS(SELECT 1 FROM public.credit_applications a JOIN public.credit_events e ON e.id=a.event_id WHERE a.kind='payment' AND NOT e.cancelled GROUP BY e.id HAVING sum(a.amount_minor)>e.amount_minor),'allocations never exceed real payment');
 r:=public.credit_repayment_state(card,0,'recorded','repayment');PERFORM pg_temp.assert_pa(jsonb_array_length(r->'events')=7 AND r->>'record_count'='7','history filtering applies before pagination');
 PERFORM pg_temp.assert_pa(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'events') WITH ORDINALITY x(value,n) JOIN jsonb_array_elements(r->'events') WITH ORDINALITY y(value,n) ON y.n=x.n+1 WHERE (x.value->>'created_at')::timestamptz<(y.value->>'created_at')::timestamptz),'history sorted by real creation time descending');
 p:=public.salary_snapshot(date_trunc('month',(SELECT due_date FROM public.credit_dues WHERE id=due_future))::date);
 payload:=public.credit_event_details(a);
 PERFORM public.credit_workflow_command(gen_random_uuid(),'refund',jsonb_build_object('event_id',a,'expected',payload->>'fingerprint','amount_minor',1000,'date',today));
 r:=public.salary_snapshot(date_trunc('month',(SELECT due_date FROM public.credit_dues WHERE id=due_future))::date);
 PERFORM pg_temp.assert_pa((p->>'card_commitment_minor')::numeric-(r->>'card_commitment_minor')::numeric=1000 AND (p->>'card_outstanding_minor')::numeric-(r->>'card_outstanding_minor')::numeric=1000 AND public.credit_repayment_state(card)->>'unallocated_minor'='500','true issuer refund credits still offset future forecasts independently of unallocated repayments');
 exported:=public.export_finance();txt:=exported::text;PERFORM public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',txt,'sha256',encode(sha256(convert_to(txt,'UTF8')),'hex')));
 PERFORM pg_temp.assert_pa(exported->>'schema_version'='14' AND public.credit_repayment_state(card)->>'unallocated_minor'='500' AND (SELECT created_at=original_created FROM public.credit_events WHERE id=b),'backup and reload retain allocations, original timestamps and unallocated money');
END$$;
RESET ROLE;
-- Bypass direct client privilege rejection to verify immutable timestamps even for backend writes.
DO $$DECLARE chosen_id uuid;BEGIN SELECT e.id INTO chosen_id FROM public.credit_events e LIMIT 1;BEGIN UPDATE public.credit_events SET created_at=created_at-interval '1 day' WHERE credit_events.id=chosen_id;RAISE EXCEPTION 'Expected immutable failure';EXCEPTION WHEN OTHERS THEN IF sqlerrm='Expected immutable failure' THEN RAISE;END IF;PERFORM pg_temp.assert_pa(sqlerrm='Creation timestamp is immutable','database creation timestamp cannot be overwritten');END;END$$;
-- Check deferred limits as the backend table owner, including rollback of a failing allocation.
DO $$DECLARE before_count bigint;pay uuid;due uuid;BEGIN
 SELECT id INTO pay FROM public.credit_events WHERE user_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd' AND kind='repayment' AND amount_minor=5000 AND NOT cancelled LIMIT 1;
 SELECT ds.id INTO due FROM public.credit_due_state ds WHERE ds.user_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd' AND remaining_minor::numeric>0 LIMIT 1;
 SELECT count(*) INTO before_count FROM public.credit_applications;
 BEGIN
  INSERT INTO public.credit_applications(user_id,event_id,due_id,kind,amount_minor) VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd',pay,due,'payment',1);
  SET CONSTRAINTS ALL IMMEDIATE;
  RAISE EXCEPTION 'Expected deferred failure';
 EXCEPTION WHEN OTHERS THEN IF sqlerrm='Expected deferred failure' THEN RAISE;END IF;PERFORM pg_temp.assert_pa(sqlerrm='CW_ALLOCATION','deferred PostgreSQL constraint prevents aggregate over-allocation');END;
 PERFORM pg_temp.assert_pa((SELECT count(*) FROM public.credit_applications)=before_count,'constraint failure rolls back partial allocation');
END$$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',false);
DO $$BEGIN
 PERFORM pg_temp.assert_pa(NOT EXISTS(SELECT 1 FROM public.credit_events),'unauthorized user cannot read operations');
 BEGIN PERFORM public.credit_repayment_state(gen_random_uuid());RAISE EXCEPTION 'Expected owner failure';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.credit_repayment_command(gen_random_uuid(),'repay','{}');RAISE EXCEPTION 'Expected owner failure';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 RAISE NOTICE 'PASS: unauthorized reads and allocation writes denied';
END$$;
RESET ROLE;

-- Reproduce the supplied 154.00 difference in isolated, synthetic data, not production.
INSERT INTO auth.users(id) VALUES('ffffffff-ffff-4fff-8fff-ffffffffffff');
INSERT INTO public.authorized_users VALUES('ffffffff-ffff-4fff-8fff-ffffffffffff');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','ffffffff-ffff-4fff-8fff-ffffffffffff',false);
DO $$DECLARE card uuid;purchase uuid;due uuid;p jsonb;payload jsonb;before_snapshot jsonb;after_snapshot jsonb;recorded_payment uuid;postings bigint;today date:=(now() AT TIME ZONE 'Africa/Cairo')::date;month date:=date_trunc('month',today)::date;BEGIN
 card:=(public.salary_command(gen_random_uuid(),'credit_configure',jsonb_build_object('name','154 reconciliation fixture','limit_minor',1000000,'available_minor',1000000,'statement_day',31,'due_day',10,'due_offset',1,'opening_due',today))->>'id')::uuid;
 purchase:=(public.credit_workflow_command(gen_random_uuid(),'purchase',jsonb_build_object('card_id',card,'amount_minor',507733,'title','Monthly dues fixture','date',today,'first_due',today))->>'id')::uuid;
 SELECT id INTO due FROM public.credit_dues WHERE event_id=purchase;
 PERFORM public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',month,'title','Direct obligations fixture','kind','obligation','amount_minor',2177000,'method','cash','payment_channel','debit','periods',1,'due_day',1));
 PERFORM public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',month,'title','Salary fixture','kind','income','income_type','salary','amount_minor',3000000,'method','cash','periods',1,'due_day',1));
 before_snapshot:=public.salary_snapshot(month);
 payload:=jsonb_build_object('card_id',card,'amount_minor',15400,'date',today,'allocations',jsonb_build_array(jsonb_build_object('due_id',due,'amount_minor',15400)));
 p:=public.credit_repayment_preview(payload);PERFORM public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',p->>'token'));
 after_snapshot:=public.salary_snapshot(month);
 PERFORM pg_temp.assert_pa(after_snapshot->>'card_commitment_minor'='507733' AND after_snapshot->>'card_outstanding_minor'='492333' AND after_snapshot#>>'{credit_reconciliation,allocated_to_month_minor}'='15400' AND after_snapshot#>>'{allocation,total_planned_minor}'='2684733','synthetic 5077.33 = 154.00 allocated + 4923.33 remaining; 21770 + 5077.33 = 26847.33');
 PERFORM pg_temp.assert_pa(after_snapshot->>'remaining_minor'=before_snapshot->>'remaining_minor','actual repayment never reduces planned salary availability a second time');
 payload:=jsonb_build_object('card_id',card,'amount_minor',1000,'date',today,'allocations','[]'::jsonb);
 p:=public.credit_repayment_preview(payload);PERFORM public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',p->>'token'));
 after_snapshot:=public.salary_snapshot(month);
 PERFORM pg_temp.assert_pa(after_snapshot->>'card_commitment_minor'='507733' AND after_snapshot->>'card_outstanding_minor'='492333' AND after_snapshot->>'remaining_minor'=before_snapshot->>'remaining_minor' AND after_snapshot#>>'{credit_reconciliation,unallocated_payment_minor}'='1000','unallocated actual repayment is not mistaken for issuer credit or a discount to planned salary expenses');
 -- An already-recorded card prepayment may be allocated to a later purchase.
 payload:=jsonb_build_object('card_id',card,'amount_minor',1000,'date',today-1,'allocations','[]'::jsonb);p:=public.credit_repayment_preview(payload);
 recorded_payment:=(public.credit_repayment_command(gen_random_uuid(),'repay',payload||jsonb_build_object('expected',p->>'token'))->>'id')::uuid;
 payload:=jsonb_build_object('card_id',card,'payment_id',recorded_payment,'amount_minor',1000,'allocations',jsonb_build_array(jsonb_build_object('due_id',due,'amount_minor',1000)));
 p:=public.credit_repayment_preview(payload);SELECT count(*) INTO postings FROM public.transactions;PERFORM public.credit_repayment_command(gen_random_uuid(),'allocate',payload||jsonb_build_object('expected',p->>'token'));
 PERFORM pg_temp.assert_pa((SELECT count(*) FROM public.transactions)=postings AND (SELECT event_date FROM public.credit_events WHERE id=recorded_payment)=today-1,'recorded card prepayment can fund a later purchase without changing its genuine date or posting money again');


END$$;
RESET ROLE;
-- Explicitly eligible second owner cannot read or allocate the first owner's card.
INSERT INTO public.authorized_users VALUES('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
SELECT set_config('test.other_card',(SELECT card_id::text FROM public.credit_profiles WHERE user_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd' LIMIT 1),false);
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',false);
DO $$BEGIN
 PERFORM pg_temp.assert_pa(NOT EXISTS(SELECT 1 FROM public.credit_events),'RLS also isolates a different authorized owner');
 BEGIN PERFORM public.credit_repayment_preview(jsonb_build_object('card_id',current_setting('test.other_card'),'amount_minor',1,'allocations','[]'::jsonb));RAISE EXCEPTION 'Expected other owner denial';EXCEPTION WHEN OTHERS THEN IF sqlerrm='Expected other owner denial' THEN RAISE;END IF;PERFORM pg_temp.assert_pa(sqlerrm='CW_UNAVAILABLE','another authorized user cannot allocate another card');END;
END$$;
RESET ROLE;
-- Legacy date correction creates a replacement without losing the originally recorded date.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
DO $$DECLARE e jsonb;r jsonb;BEGIN
 e:=public.credit_event_details((SELECT id FROM public.credit_events WHERE title='Genuine legacy timestamp'));
 r:=public.credit_workflow_command(gen_random_uuid(),'edit',jsonb_build_object('event_id',e->>'id','expected',e->>'fingerprint','amount_minor',1000,'title','Legacy corrected effective date','date','2020-01-03'));
 PERFORM pg_temp.assert_pa((SELECT event_date='2020-01-03' AND purchase_date='2020-01-01' FROM public.credit_events WHERE id=(r->>'id')::uuid) AND (SELECT created_at='2020-01-02T07:08:09Z' FROM public.credit_events WHERE id=(e->>'id')::uuid),'legacy replacement preserves genuine creation timestamp and original purchase date');
END$$;
RESET ROLE;
