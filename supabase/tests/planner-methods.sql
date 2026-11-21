-- Synthetic local fixtures only. Run after credit-workflow.sql.
create function pg_temp.assert_credit(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
set role authenticated;
do $$
#variable_conflict use_variable
declare card uuid;sid uuid;r jsonb;e jsonb;s jsonb;key uuid:=gen_random_uuid();today date:=(now() at time zone 'Africa/Cairo')::date;m date:=date_trunc('month',today)::date;n bigint;debt numeric;stmt uuid;payload jsonb;txt text;
begin
 card:=(public.salary_command(gen_random_uuid(),'credit_configure',jsonb_build_object('name','Planner card','limit_minor',100000,'available_minor',100000,'statement_day',31,'due_day',10,'due_offset',1,'opening_due',today))->>'id')::uuid;
 r:=public.credit_workflow_command(gen_random_uuid(),'purchase',jsonb_build_object('card_id',card,'amount_minor',10000,'title','Planner purchase','date',today));
 r:=public.credit_workflow_command(gen_random_uuid(),'statement',jsonb_build_object('card_id',card,'start_date',today-10,'end_date',today-1,'due_date',today+10,'amount_minor',10000));stmt:=(r->>'id')::uuid;
 select count(*) into n from public.accounts where user_id=auth.uid() and kind in('cash','bank');
 r:=public.credit_workflow_command(key,'repay',jsonb_build_object('card_id',card,'amount_minor',3000,'date',today,'planner',true,'payment_channel','debit','notes','Debit note'));
 perform pg_temp.assert_credit(public.credit_workflow_command(key,'repay',jsonb_build_object('card_id',card,'amount_minor',3000,'date',today,'planner',true,'payment_channel','debit','notes','Debit note'))=r,'account-free repayment retry creates one event');
 perform pg_temp.assert_credit((select count(*) from public.accounts where user_id=auth.uid() and kind in('cash','bank'))=n,'no fabricated cash/bank accounts or opening balances');
 perform pg_temp.assert_credit((select remaining_minor::numeric from public.statement_balances where id=stmt)=7000,'Debit repayment reduces bank statement by exact amount');
 e:=public.credit_event_details((r->>'id')::uuid);
 r:=public.credit_workflow_command(gen_random_uuid(),'edit',jsonb_build_object('event_id',e->>'id','expected',e->>'fingerprint','amount_minor',2500,'date',today,'planner',true,'payment_channel','cash','title','Corrected repayment','notes','Cash correction'));
 perform pg_temp.assert_credit((select remaining_minor::numeric from public.statement_balances where id=stmt)=7500,'Cash correction reverses old Debit journal and updates statement once');
 s:=public.salary_snapshot(m);perform pg_temp.assert_credit((select count(*) from jsonb_array_elements(s->'payments') x where x->>'source'='credit' and x->>'id'=r->>'id' and not (x->>'reversed')::boolean)=1,'repayment appears once in actual payment month');
 sid:=(public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',m,'title','Recurring debit','kind','obligation','amount_minor',5000,'method','cash','payment_channel','debit','recurring',true,'due_day',31))->>'id')::uuid;
 select (x->>'series_id')::uuid into sid from jsonb_array_elements(public.salary_occurrences(m)) x where x->>'title'='Recurring debit';
 r:=public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('planner',true,'series_id',sid,'month',m,'amount_minor',2000,'payment_channel','debit','date',today,'notes','Debit obligation'));
 perform pg_temp.assert_credit((select amount_minor from public.salary_payments where id=(r->>'id')::uuid)=2000,'Debit obligation payment requires no source account');
 r:=public.salary_command(gen_random_uuid(),'payment_edit',jsonb_build_object('planner',true,'source','salary','id',r->>'id','amount_minor',1000,'payment_channel','cash','date',today,'notes','Changed to Cash'));
 perform pg_temp.assert_credit((select amount_minor from public.salary_payments where id=(r->>'id')::uuid)=1000,'Cash correction persists without a wallet');

 perform public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',m,'title','Planner salary receipt','kind','income','income_type','additional','amount_minor',10000,'method','cash','recurring',false,'due_day',1));
 select (x->>'series_id')::uuid into sid from jsonb_array_elements(public.salary_occurrences(m)) x where x->>'title'='Planner salary receipt';
 r:=public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('planner',true,'series_id',sid,'month',m,'amount_minor',9000,'payment_channel','debit','date',today));
 perform pg_temp.assert_credit((select value->>'effective_income_minor' from jsonb_array_elements(public.salary_occurrences(m)) where value->>'series_id'=sid::text)='9000','actual income receipt is independent of bank assets and replaces its estimate correctly');
 select count(*) into n from public.transactions where user_id=auth.uid();
 begin
  perform public.credit_workflow_command(gen_random_uuid(),'repay',jsonb_build_object('card_id',card,'amount_minor',999999,'date',today,'planner',true,'payment_channel','debit'));
  raise exception 'Expected overpayment rejection';
 exception when others then if sqlerrm='Expected overpayment rejection' then raise;end if;end;
 perform pg_temp.assert_credit((select count(*) from public.transactions where user_id=auth.uid())=n,'failed account-free repayment leaves no partial journal');
 payload:=public.export_finance();txt:=payload::text;
 perform public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',txt,'sha256',encode(sha256(convert_to(txt,'UTF8')),'hex')));
 perform pg_temp.assert_credit(((public.export_finance()->'tables')-'operation_requests')=((payload->'tables')-'operation_requests'),'version 12 backup round-trip preserves methods, payment dates and internal clearing records');
 perform pg_temp.assert_credit(not exists(select 1 from public.transactions where user_id=auth.uid() and source_id in(select id from public.accounts where kind='settlement_clearing') and kind='opening'),'no synthetic opening or funding transfers');
end$$;
reset role;
insert into auth.users(id) values('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
insert into public.authorized_users values('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
set role authenticated;
select set_config('request.jwt.claim.sub','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',false);
do $$declare card uuid;today date:=(now() at time zone 'Africa/Cairo')::date;r jsonb;begin
 card:=(public.salary_command(gen_random_uuid(),'credit_configure',jsonb_build_object('name','No-wallet card','limit_minor',100000,'available_minor',90000,'statement_day',31,'due_day',10,'due_offset',1,'opening_due',today))->>'id')::uuid;
 r:=public.credit_workflow_command(gen_random_uuid(),'repay',jsonb_build_object('card_id',card,'amount_minor',1000,'date',today,'planner',true,'payment_channel','debit'));
 perform pg_temp.assert_credit((public.credit_card_details(card)#>>'{profile,balance_minor}')::numeric=-9000 and not exists(select 1 from public.accounts where user_id=auth.uid() and kind in('cash','bank')),'new owner can repay card with no wallet or bank account at all');
 perform pg_temp.assert_credit((select count(*) from public.credit_events)=1,'RLS keeps other owners financial records isolated');
end$$;
-- Refund retry uses the same request even after its source fingerprint changes.
do $$declare card uuid;purchase uuid;k uuid:=gen_random_uuid();request jsonb;r jsonb;balance text;begin
 select p.card_id into card from public.credit_profiles p join public.accounts a on a.id=p.card_id where p.user_id=auth.uid() and a.name='No-wallet card';
 purchase:=(public.credit_workflow_command(gen_random_uuid(),'purchase',jsonb_build_object('card_id',card,'title','Refund retry fixture','amount_minor',10000,'date',(now() at time zone 'Africa/Cairo')::date))->>'id')::uuid;
 request:=jsonb_build_object('event_id',purchase,'expected',public.credit_event_details(purchase)->>'fingerprint','amount_minor',2000,'date',(now() at time zone 'Africa/Cairo')::date,'notes','Refund retry note');
 r:=public.credit_workflow_command(k,'refund',request);
 balance:=public.credit_card_details(card)#>>'{profile,balance_minor}';
 perform pg_temp.assert_credit(public.credit_workflow_command(k,'refund',request)=r,'refund retry returns the original result after the source fingerprint changed');
 perform pg_temp.assert_credit((public.credit_card_details(card)#>>'{profile,balance_minor}')=balance and (select count(*) from public.credit_events where user_id=auth.uid() and kind='refund' and reference_id=purchase)=1,'refund retry creates one event, one financial correction and stable debt');
end$$;
