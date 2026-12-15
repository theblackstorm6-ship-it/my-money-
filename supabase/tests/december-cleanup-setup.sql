-- Disposable database only. Test financial records are deliberately committed here.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
select public.post_transaction(gen_random_uuid(),'opening',5000,null,null,'','Cleanup unrelated November','cash');
select public.post_transaction(gen_random_uuid(),'opening',5000,null,null,'','Cleanup December location','cash') as december_opening \gset
select destination_id as december_account from public.transactions where id=:'december_opening' \gset
select public.salary_command(gen_random_uuid(),'item_create','{"month":"2026-10-01","title":"Cleanup recurring December","kind":"obligation","amount_minor":1000,"recurring":true,"method":"cash","payment_channel":"cash","periods":1,"due_day":1}')->>'series_id' as december_series \gset
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'december_series','month','2026-12-01','amount_minor',300,'payment_channel','cash','account_id',:'december_account'));
select public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Cleanup unrelated old card","limit_minor":10000,"available_minor":10000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2026-06-10"}');
select public.obligation_command(gen_random_uuid(),'create','{"title":"Cleanup retained principal","kind":"installment","amount_minor":2000,"periods":2,"start_date":"2026-12-01","existing":true}');
select public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Cleanup retained raw card","limit_minor":10000,"available_minor":10000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2027-01-10"}')->>'id' as raw_card \gset
select public.post_transaction(gen_random_uuid(),'expense',500,:'raw_card',null,'Old independent card charge');
select public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month','2026-12-01','title','Cleanup December card plan','kind','obligation','amount_minor',100,'recurring',false,'method','visa','card_id',:'raw_card','periods',1,'due_day',1));
reset role;
update public.transactions set created_at='2026-11-15T12:00:00Z' where destination_id in(select id from public.accounts where name in('Cleanup unrelated November','Cleanup unrelated old card'));
commit;
