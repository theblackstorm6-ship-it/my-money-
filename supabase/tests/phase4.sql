begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.authorized_users values('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select public.post_transaction(gen_random_uuid(),'opening',100000,null,null,'','Cash','cash') as t \gset
select destination_id as cash from public.transactions where id=:'t' \gset
select public.post_transaction(gen_random_uuid(),'income',20000,null,:'cash','Income');
select public.plan_command(gen_random_uuid(),'create',jsonb_build_object('title','Budget','month',date_trunc('month',now()),'due_date',(now() at time zone 'Africa/Cairo')::date,'kind','requirement','mode','funded','amount_minor',10000,'recurring',true)) ->> 'id' as plan \gset
select public.plan_command(gen_random_uuid(),'fund',jsonb_build_object('id',:'plan','amount_minor',8000));
select public.plan_command(gen_random_uuid(),'spend',jsonb_build_object('id',:'plan','amount_minor',3000,'account_id',:'cash'));
select public.obligation_command(gen_random_uuid(),'create',jsonb_build_object('title','Loan','kind','debt','amount_minor',6000,'periods',2,'start_date',(now() at time zone 'Africa/Cairo')::date,'account_id',:'cash'));
select public.finance_report(date_trunc('month',now())::date) as report \gset
select pg_temp.assert_true(:'report'::jsonb->>'cash_minor'='123000','cash uses actual ledger, including principal');
select pg_temp.assert_true(:'report'::jsonb->>'actual_income_minor'='20000' and :'report'::jsonb->>'actual_expense_minor'='3000','report excludes borrowing and envelope funding from income/expense');
select pg_temp.assert_true(:'report'::jsonb->>'reserved_minor'='5000' and :'report'::jsonb->>'unreserved_requirements_minor'='2000' and :'report'::jsonb->>'safe_to_spend_minor'='113000','safe to spend deducts reserve and only unreserved due requirement and due principal');
select pg_temp.assert_true(:'report'::jsonb->>'net_worth_minor'='117000','net worth includes debt without double deduction');
select pg_temp.assert_true(jsonb_array_length(:'report'::jsonb->'forecast')=6 and (:'report'::jsonb->'forecast'->0->>'closing_cash_minor')='113000','forecast counts remaining expense and principal once');
select pg_temp.assert_true((:'report'::jsonb->'forecast'->1->>'outgoing_minor')='13000','future recurring base and remaining loan installment forecast');
select pg_temp.assert_true(:'report'::jsonb->>'actual_surplus_minor'='17000','surplus uses recognized income and expense');
select pg_temp.assert_true((public.finance_report(date_trunc('month',now())::date,6,100)->'transactions')='[]'::jsonb,'report transaction pagination');
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$declare failed boolean:=false;begin begin perform public.finance_report(date_trunc('month',now())::date);exception when insufficient_privilege then failed:=true;end;perform pg_temp.assert_true(failed,'unauthorized reports denied');end$$;
rollback;
