-- Local synthetic fixture ONLY, after full-reset-setup.sql.
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $$declare card uuid;sid uuid;today date:=(now() at time zone 'Africa/Cairo')::date;m date:=date_trunc('month',today)::date;begin
 card:=(public.salary_command(gen_random_uuid(),'credit_configure',jsonb_build_object('name','Polish reset card','limit_minor',100000,'available_minor',100000,'statement_day',31,'due_day',10,'due_offset',1,'opening_due',today))->>'id')::uuid;
 perform public.credit_workflow_command(gen_random_uuid(),'purchase',jsonb_build_object('card_id',card,'amount_minor',6000,'title','Polish reset purchase','date',today,'notes','Reset financial note'));
 perform public.credit_workflow_command(gen_random_uuid(),'repay',jsonb_build_object('card_id',card,'amount_minor',2000,'date',today,'planner',true,'payment_channel','debit'));
 perform public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',m,'kind','obligation','title','Polish recurring item','amount_minor',5000,'method','cash','payment_channel','cash','recurring',true,'due_day',31,'emoji','i001','notes','Recurring financial note'));
 select (x->>'series_id')::uuid into sid from jsonb_array_elements(public.salary_occurrences(m)) x where x->>'title'='Polish recurring item';
 perform public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',sid,'month',m,'amount_minor',1000,'date',today,'planner',true,'payment_channel','cash','notes','Cash clearing receipt'));
 perform reset_test.assert_true((select count(*) from public.accounts where user_id=auth.uid() and kind='settlement_clearing')=2,'reset fixture includes both internal Cash/Debit settlement methods');
 update reset_test.before_data set payload=public.export_finance() where user_id=auth.uid();
end$$;
