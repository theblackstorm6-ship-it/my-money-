-- Disposable historical fixtures: timestamps deliberately precede migration 014.
CREATE SCHEMA repayment_upgrade_test;
INSERT INTO auth.users(id) VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
INSERT INTO public.authorized_users VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
SELECT public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Historical card","limit_minor":100000,"available_minor":100000,"statement_day":31,"due_day":10,"due_offset":1,"opening_due":"2026-12-10"}');
SELECT public.credit_workflow_command(gen_random_uuid(),'purchase',jsonb_build_object('card_id',(SELECT card_id FROM public.credit_profiles WHERE user_id=auth.uid()),'amount_minor',1000,'title','Genuine legacy timestamp','date','2020-01-01'));
SELECT public.credit_workflow_command(gen_random_uuid(),'purchase',jsonb_build_object('card_id',(SELECT card_id FROM public.credit_profiles WHERE user_id=auth.uid()),'amount_minor',1000,'title','Legacy tied creation timestamp','date','2021-01-01'));
RESET ROLE;
UPDATE public.credit_events SET created_at='2020-01-02T07:08:09Z' WHERE user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
CREATE TABLE repayment_upgrade_test.before_data AS SELECT (SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM public.credit_events e) events,(SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM public.credit_applications a) applications,(SELECT jsonb_agg(to_jsonb(u) ORDER BY id) FROM auth.users u) users;
