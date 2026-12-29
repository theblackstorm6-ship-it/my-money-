-- Disposable fixture snapshot immediately before migration 013.
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
-- Seed an old-format recurring receipt whose snapshot predates the category column.
DO $$DECLARE sid uuid;mo date:=date_trunc('month',now() AT TIME ZONE 'Africa/Cairo')::date;BEGIN
 sid:=(public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',mo,'title','Pre-013 paid recurring','kind','obligation','amount_minor',10000,'method','cash','payment_channel','cash','recurring',true,'due_day',28,'notes','Pre-upgrade note'))->>'series_id')::uuid;
 PERFORM public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('planner',true,'series_id',sid,'month',(mo+interval '1 month')::date,'amount_minor',1000,'payment_channel','cash','date',(now() AT TIME ZONE 'Africa/Cairo')::date));
END$$;
CREATE TABLE credit_upgrade_test.before_recurring AS SELECT public.export_finance()->'tables' AS tables,(SELECT jsonb_agg(to_jsonb(u)) FROM auth.users u) AS auth_users;
