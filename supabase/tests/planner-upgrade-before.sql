-- Local fixture snapshot immediately before 012.
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
create table credit_upgrade_test.before_planner as select public.export_finance()->'tables' as tables,(select jsonb_agg(to_jsonb(u)) from auth.users u) as auth_users;
