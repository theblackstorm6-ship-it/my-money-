-- Disposable test database ONLY. Never execute this fixture in hosted Supabase.
alter table auth.users add column email text, add column encrypted_password text;
insert into auth.users values
 ('11111111-1111-4111-8111-111111111111','reset-owner@example.test','synthetic-owner-hash'),
 ('22222222-2222-4222-8222-222222222222','untouched@example.test','synthetic-other-hash');
insert into public.authorized_users values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
create schema reset_test;
grant usage on schema reset_test to authenticated;
create table reset_test.before_data(user_id uuid primary key,payload jsonb);
create table public.integration_state(key text primary key,value text);
insert into public.integration_state values('existing-connection','synthetic-integration-must-remain');
create function reset_test.assert_true(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
create function reset_test.seed_finances(uid uuid) returns void language plpgsql as $$
declare cash uuid;bank uuid;card uuid;sid uuid;receipt uuid;plan uuid;contract uuid;schedule uuid;wish uuid;opening uuid;association uuid;
begin
 perform set_config('request.jwt.claim.sub',uid::text,true);
 opening:=public.post_transaction(gen_random_uuid(),'opening',5000000,null,null,'','Reset fixture cash','cash');
 select destination_id into cash from public.transactions where id=opening;
 opening:=public.post_transaction(gen_random_uuid(),'opening',5000000,null,null,'','Reset fixture bank','bank');
 select destination_id into bank from public.transactions where id=opening;
 perform public.post_transaction(gen_random_uuid(),'income',100000,null,bank,'Independent income');
 perform public.post_transaction(gen_random_uuid(),'expense',5000,cash,null,'Independent expense');
 perform public.post_transaction(gen_random_uuid(),'transfer',1000,bank,cash,'Transfer');
 perform public.salary_command(gen_random_uuid(),'buffer','{"amount_minor":5000}');
 sid:=(public.salary_command(gen_random_uuid(),'item_create','{"month":"2026-12-01","title":"December salary","kind":"income","income_type":"salary","amount_minor":2800000,"recurring":true,"method":"cash","periods":1,"due_day":1}')->>'series_id')::uuid;
 perform public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',sid,'month','2026-12-01','amount_minor',2800000,'account_id',bank));
 sid:=(public.salary_command(gen_random_uuid(),'item_create','{"month":"2026-12-01","title":"Recurring obligation","kind":"obligation","amount_minor":30000,"recurring":true,"method":"cash","payment_channel":"cash","periods":1,"due_day":1}')->>'series_id')::uuid;
 receipt:=(public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',sid,'month','2026-12-01','amount_minor',10000,'payment_channel','cash','account_id',cash))->>'id')::uuid;
 perform public.salary_command(gen_random_uuid(),'reverse_payment',jsonb_build_object('id',receipt));
 perform public.salary_command(gen_random_uuid(),'item_edit',jsonb_build_object('series_id',sid,'month','2026-12-01','scope','month','amount_minor',35000));
 perform public.salary_command(gen_random_uuid(),'item_stop',jsonb_build_object('series_id',sid,'month','2027-01-01'));
 plan:=(public.plan_command(gen_random_uuid(),'create','{"title":"Legacy funded envelope","month":"2026-12-01","due_date":"2026-12-01","kind":"requirement","mode":"funded","amount_minor":10000,"recurring":true}')->>'id')::uuid;
 perform public.plan_command(gen_random_uuid(),'fund',jsonb_build_object('id',plan,'amount_minor',5000));
 perform public.plan_command(gen_random_uuid(),'spend',jsonb_build_object('id',plan,'amount_minor',1000,'account_id',cash));
 contract:=(public.obligation_command(gen_random_uuid(),'create','{"title":"Existing installment","kind":"installment","amount_minor":20000,"periods":2,"start_date":"2026-12-01","existing":true}')->>'id')::uuid;
 select id into schedule from public.payment_schedules where obligation_id=contract and sequence=1;
 perform public.obligation_command(gen_random_uuid(),'settle',jsonb_build_object('schedule_id',schedule,'amount_minor',1000,'account_id',cash));
 perform public.obligation_command(gen_random_uuid(),'create',jsonb_build_object('title','Personal debt','kind','debt','amount_minor',10000,'periods',2,'start_date','2026-12-01','account_id',bank));
 perform public.obligation_command(gen_random_uuid(),'create',jsonb_build_object('title','Receivable','kind','receivable','amount_minor',10000,'periods',2,'start_date','2026-12-01','account_id',cash));
 -- Administrator-only fixture for historical association records predating migration 008.
 association:=(public.obligation_command_legacy(gen_random_uuid(),'create','{"title":"Historical association","kind":"association","amount_minor":6000,"periods":3,"payout_period":2,"start_date":"2026-12-01"}')->>'id')::uuid;
 perform public.sync_legacy_association_plans(uid);
 card:=(public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Reset fixture card","limit_minor":1000000,"available_minor":900000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2026-12-10"}')->>'id')::uuid;
 perform public.salary_command(gen_random_uuid(),'credit_installment',jsonb_build_object('card_id',card,'title','Card installments','amount_minor',30000,'first_due',(now() at time zone 'Africa/Cairo')::date+20,'periods',3));
 perform public.salary_command(gen_random_uuid(),'credit_repay',jsonb_build_object('card_id',card,'amount_minor',5000,'account_id',bank));
 perform public.obligation_command(gen_random_uuid(),'statement',jsonb_build_object('card_id',card,'start_date','2026-01-01','end_date',(now() at time zone 'Africa/Cairo')::date,'due_date',(now() at time zone 'Africa/Cairo')::date+20));
 wish:=(public.salary_command(gen_random_uuid(),'wish_create','{"title":"Split wishlist","amount_minor":10000,"method":"cash","payment_channel":"split","cash_share_minor":4000,"periods":1}')->>'id')::uuid;
 perform public.salary_command(gen_random_uuid(),'wish_approve',jsonb_build_object('id',wish,'month','2026-12-01'));
 select approved_series_id into sid from public.salary_wishlist where id=wish;
 perform public.salary_command(gen_random_uuid(),'pay_split',jsonb_build_object('series_id',sid,'month','2026-12-01','parts',jsonb_build_array(jsonb_build_object('payment_channel','cash','amount_minor',4000,'account_id',cash),jsonb_build_object('payment_channel','debit','amount_minor',6000,'account_id',bank))));
 perform public.data_command(gen_random_uuid(),'stage_import','{"source_url":"https://example.test/synthetic-import","currency":"EGP","rows":[{"source_id":"synthetic","month":"2026-12-01","due_date":"2026-12-01","kind":"requirement","mode":"direct","priority":1,"title":"Reviewed legacy import","amount_minor":1000,"recurring":false,"reviewed":true}]}');
 perform public.salary_command(gen_random_uuid(),'notes_set',jsonb_build_object('entity','account','target_id',cash,'notes','Synthetic reset note fixture'));
 insert into reset_test.before_data values(uid,public.export_finance());
end$$;
select reset_test.seed_finances('11111111-1111-4111-8111-111111111111');
select reset_test.seed_finances('22222222-2222-4222-8222-222222222222');
select reset_test.assert_true(not exists(select 1 from reset_test.before_data b cross join lateral jsonb_each(b.payload->'tables') t where jsonb_array_length(t.value)=0),'fixture covers every financial table for both users');
