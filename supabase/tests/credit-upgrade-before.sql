-- Test sentinel only, before 011, in a disposable database.
insert into auth.users(id) values('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
insert into public.authorized_users values('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
select public.salary_command(gen_random_uuid(),'credit_configure',jsonb_build_object('name','Upgrade preservation sentinel','limit_minor',100000,'available_minor',90000,'statement_day',20,'due_day',10,'due_offset',1,'opening_due',(now() at time zone 'Africa/Cairo')::date+10));
select public.salary_command(gen_random_uuid(),'credit_purchase',jsonb_build_object('card_id',(select card_id from public.credit_profiles where user_id=auth.uid()),'title','Historical sentinel purchase','amount_minor',500,'notes','Historical sentinel note'));
select public.obligation_command(gen_random_uuid(),'statement',jsonb_build_object('card_id',(select card_id from public.credit_profiles where user_id=auth.uid()),'start_date',(now() at time zone 'Africa/Cairo')::date-30,'end_date',(now() at time zone 'Africa/Cairo')::date,'due_date',(now() at time zone 'Africa/Cairo')::date+10));
create schema credit_upgrade_test;
create table credit_upgrade_test.before as select public.export_finance()->'tables' tables,(select jsonb_agg(to_jsonb(s)) from public.statement_balances s where s.user_id=auth.uid()) statements,(select jsonb_agg(to_jsonb(u)) from auth.users u) auth_users;
