-- Disposable Docker fixture only. No real financial data.
begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.authorized_users values('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select pg_temp.assert_true(jsonb_array_length(public.salary_snapshot('2026-12-01')->'profiles')=0 and public.salary_snapshot('2026-12-01')->>'unconfigured_card_minor'='0','zero-card owner has no invented cards or debt');
select public.post_transaction(gen_random_uuid(),'opening',1000000,null,null,'','Cash','cash') as opening \gset
select destination_id as cash from public.transactions where id=:'opening' \gset
select public.salary_command(gen_random_uuid(),'item_create','{"month":"2026-11-01","title":"Base salary","kind":"income","income_type":"salary","amount_minor":2800000,"recurring":true,"method":"cash","periods":1,"due_day":1}')->>'series_id' as salary \gset
select public.salary_snapshot('2026-12-01') as snap \gset
select pg_temp.assert_true(:'snap'::jsonb->>'estimated_income_minor'='2800000' and :'snap'::jsonb->'income_breakdown'->>'total_minor'='2800000','28000 salary alone reconciles to 28000, not 32000');
select public.salary_command(gen_random_uuid(),'item_create','{"month":"2026-11-01","title":"Additional 4000","kind":"income","income_type":"additional","amount_minor":400000,"recurring":true,"method":"cash","periods":1,"due_day":1}')->>'series_id' as additional \gset
select public.salary_snapshot('2026-12-01') as snap \gset
select pg_temp.assert_true(:'snap'::jsonb->>'estimated_income_minor'='3200000' and :'snap'::jsonb->'income_breakdown'->>'additional_minor'='400000' and jsonb_array_length(:'snap'::jsonb->'income_breakdown'->'components')=2,'4000 extra is explicitly attributed to its actual additional-income source');
select public.salary_command(gen_random_uuid(),'item_edit',jsonb_build_object('series_id',:'salary','month','2026-12-01','scope','month','amount_minor',2850000));
select public.salary_snapshot('2026-12-01') as snap \gset
select pg_temp.assert_true(:'snap'::jsonb->'income_breakdown'->>'base_minor'='2800000' and :'snap'::jsonb->'income_breakdown'->>'adjustments_minor'='50000' and :'snap'::jsonb->'income_breakdown'->>'total_minor'='3250000','salary adjustment is separate and always reconciles');
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'salary','month','2026-12-01','amount_minor',3000000,'account_id',:'cash'))->>'id' as paid \gset
select pg_temp.assert_true(public.salary_snapshot('2026-12-01')->>'estimated_income_minor'='3250000' and public.salary_snapshot('2026-12-01')->>'effective_income_minor'='3400000','actual receipts never silently replace the expected-income label/value');
select public.salary_command(gen_random_uuid(),'payment_edit',jsonb_build_object('source','salary','id',:'paid','amount_minor',2850000,'account_id',:'cash'));
select pg_temp.assert_true(public.salary_snapshot('2026-12-01')->>'effective_income_minor'='3250000' and (select count(*)=1 from public.journal_reversals),'confirmed income edits use a reversal and a new atomic receipt');
select public.salary_command(gen_random_uuid(),'item_cancel',jsonb_build_object('series_id',:'additional','month','2027-01-01'));
select pg_temp.assert_true(public.salary_snapshot('2027-01-01')->>'estimated_income_minor'='2800000' and public.salary_snapshot('2026-12-01')->>'estimated_income_minor'='3250000','forward cancellation removes future recurrence and preserves earlier income');
select public.salary_command(gen_random_uuid(),'item_delete',jsonb_build_object('series_id',:'additional','month','2026-12-01'));
select pg_temp.assert_true(public.salary_snapshot('2026-12-01')->>'estimated_income_minor'='2850000','deleting an unconfirmed month removes the extra income without hardcoding salary');
select id as active_paid from public.salary_payments p where p.series_id=:'salary' and not p.voided and not exists(select 1 from public.journal_reversals j where j.original_id=p.transaction_id) \gset
select set_config('test.active_paid',:'active_paid',true),set_config('test.cash',:'cash',true);
do $$declare failed boolean:=false;n bigint;begin
 select count(*) into n from public.transactions;
 begin perform public.salary_command(gen_random_uuid(),'payment_edit',jsonb_build_object('source','salary','id',current_setting('test.active_paid'),'amount_minor',-1,'account_id',current_setting('test.cash')));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed and (select count(*)=n from public.transactions),'failed replacement rolls back its reversal and leaves the original receipt intact');
end$$;
select public.obligation_command(gen_random_uuid(),'create','{"title":"Receivable collection 4000","kind":"receivable","amount_minor":400000,"periods":1,"existing":true,"start_date":"2026-12-01"}');
select pg_temp.assert_true(public.salary_snapshot('2026-12-01')->'income_breakdown'->>'collections_minor'='400000' and public.salary_snapshot('2026-12-01')->>'estimated_income_minor'='3250000','legacy receivable inflows are explicitly identified separately from salary');
select public.plan_command(gen_random_uuid(),'create','{"title":"Legacy expense","month":"2026-11-01","due_date":"2026-11-01","kind":"requirement","mode":"direct","amount_minor":1000}')->>'id' as legacy_plan \gset
select public.plan_command(gen_random_uuid(),'spend',jsonb_build_object('id',:'legacy_plan','amount_minor',100,'account_id',:'cash'));
select transaction_id as legacy_tid from public.plan_events where item_id=:'legacy_plan' \gset
select public.salary_command(gen_random_uuid(),'payment_edit',jsonb_build_object('source','legacy','transaction_id',:'legacy_tid','amount_minor',200,'account_id',:'cash'));
select pg_temp.assert_true((select paid_minor='200' from public.plan_balances where id=:'legacy_plan'),'legacy receipt editing retains history and reconciles its original plan');
select public.salary_command(gen_random_uuid(),'wish_create','{"title":"Disposable wish","amount_minor":10000,"method":"cash","periods":1}')->>'id' as wish \gset
select public.salary_command(gen_random_uuid(),'wish_approve',jsonb_build_object('id',:'wish','month','2026-12-01'));
select public.salary_command(gen_random_uuid(),'wish_delete',jsonb_build_object('id',:'wish'));
select pg_temp.assert_true(public.salary_snapshot('2026-12-01')->>'optional_minor'='0' and (select deleted_at is not null from public.salary_wishlist where id=:'wish'),'deleting an approved unpaid wish safely removes its plan');
select public.salary_command(gen_random_uuid(),'cards_visibility','{"hidden":true}');
select pg_temp.assert_true(public.salary_snapshot('2026-12-01')->>'cards_hidden'='true','optional navigation visibility persists on the server');
select public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Optional card","limit_minor":100000,"available_minor":100000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2026-12-10"}')->>'id' as card \gset
select public.salary_command(gen_random_uuid(),'card_archive',jsonb_build_object('card_id',:'card'));
select pg_temp.assert_true(jsonb_array_length(public.salary_snapshot('2026-12-01')->'profiles')=0 and (select count(*)=1 from public.accounts where id=:'card'),'zero-debt card can be removed from active UI while audit history remains');
select public.salary_command(gen_random_uuid(),'card_restore',jsonb_build_object('card_id',:'card'));
select public.salary_command(gen_random_uuid(),'credit_purchase',jsonb_build_object('card_id',:'card','title','Purchase','amount_minor',10000,'date','2026-01-01'))->>'id' as purchase \gset
select set_config('test.card',:'card',true),set_config('test.salary',:'salary',true),set_config('test.cash',:'cash',true);
do $$declare failed boolean:=false;begin
 begin perform public.salary_command(gen_random_uuid(),'card_archive',jsonb_build_object('card_id',current_setting('test.card')));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'outstanding card obligations prevent unsafe closure');
 failed:=false;
 begin perform public.salary_command(gen_random_uuid(),'item_delete',jsonb_build_object('series_id',current_setting('test.salary'),'month','2026-12-01'));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'confirmed salary history cannot be deleted');
end$$;
select public.salary_command(gen_random_uuid(),'credit_refund',jsonb_build_object('event_id',:'purchase','amount_minor',1000))->>'id' as refund \gset
select public.salary_command(gen_random_uuid(),'credit_event_replace',jsonb_build_object('event_id',:'refund','amount_minor',2000));
select pg_temp.assert_true((select balance_minor='-8000' from public.account_balances where id=:'card'),'refund editing reverses the old refund before adding the corrected amount');
select public.salary_command(gen_random_uuid(),'credit_repay',jsonb_build_object('card_id',:'card','amount_minor',3000,'account_id',:'cash'))->>'id' as repayment \gset
select public.salary_command(gen_random_uuid(),'payment_edit',jsonb_build_object('source','credit','id',:'repayment','amount_minor',4000,'account_id',:'cash'));
select pg_temp.assert_true((select balance_minor='-4000' from public.account_balances where id=:'card'),'card repayment editing adjusts both ledger and FIFO allocations once');
select public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month','2026-12-01','title','Future card plan','kind','optional','amount_minor',1000,'method','visa','card_id',:'card','periods',1,'due_day',1))->>'series_id' as card_plan \gset
select public.salary_command(gen_random_uuid(),'item_cancel',jsonb_build_object('series_id',:'card_plan','month','2026-12-01'));
select pg_temp.assert_true(not exists(select 1 from jsonb_array_elements(public.salary_occurrences('2026-12-01')) where value->>'series_id'=:'card_plan'),'cancelling an unconfirmed card plan removes its virtual future installments');
select public.post_transaction(gen_random_uuid(),'expense',1000,:'cash',null,'Independent expense') as independent \gset
select public.salary_command(gen_random_uuid(),'journal_edit',jsonb_build_object('id',:'independent','amount_minor',2000,'account_id',:'cash','description','Corrected independent expense'))->>'transaction_id' as corrected_journal \gset
select public.salary_command(gen_random_uuid(),'journal_cancel',jsonb_build_object('id',:'corrected_journal'));
select pg_temp.assert_true((select count(*)=2 from public.journal_reversals where original_id in(:'independent',:'corrected_journal')),'independent expense edits and cancellations preserve two compensating journal links');
select public.obligation_command(gen_random_uuid(),'create','{"title":"Legacy installment to correct","kind":"installment","amount_minor":6000,"periods":2,"existing":true,"start_date":"2026-12-01"}')->>'id' as contract \gset
select public.salary_command(gen_random_uuid(),'legacy_contract_edit',jsonb_build_object('id',:'contract','title','Corrected old installment','amount_minor',8000,'periods',4,'start_date','2026-12-01'))->>'id' as corrected_contract \gset
select pg_temp.assert_true((select cancelled_at is not null from public.obligations where id=:'contract') and (select sum(amount_minor)=8000 and count(*)=4 from public.schedule_balances where obligation_id=:'corrected_contract'),'legacy installment correction reverses origin and replaces schedule without orphan payments');
select id as cancelled_schedule from public.payment_schedules where obligation_id=:'corrected_contract' order by sequence limit 1 \gset
select public.salary_command(gen_random_uuid(),'legacy_contract_cancel',jsonb_build_object('id',:'corrected_contract'));
select set_config('test.cancelled_schedule',:'cancelled_schedule',true);
do $$declare failed boolean:=false;begin
 begin perform public.obligation_command(gen_random_uuid(),'settle',jsonb_build_object('schedule_id',current_setting('test.cancelled_schedule'),'amount_minor',1,'account_id',current_setting('test.cash')));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'cancelled legacy contracts cannot accept payments through the old API');
end$$;
select public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Paid plan card","limit_minor":10000,"available_minor":10000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2026-12-10"}')->>'id' as paid_card \gset
select public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('title','Paid future plan','month','2027-01-01','kind','optional','amount_minor',1000,'method','visa','card_id',:'paid_card','periods',1,'due_day',1))->>'series_id' as paid_plan \gset
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'paid_plan','month','2027-01-01','amount_minor',1000));
select public.salary_command(gen_random_uuid(),'credit_repay',jsonb_build_object('card_id',:'paid_card','amount_minor',1000,'account_id',:'cash'));
select public.salary_command(gen_random_uuid(),'card_archive',jsonb_build_object('card_id',:'paid_card'));
select pg_temp.assert_true((select archived_at is not null from public.accounts where id=:'paid_card'),'fully paid plans do not trap a zero-balance card in the active interface');
select public.salary_command(gen_random_uuid(),'wish_create','{"title":"Cash to credit scenario","amount_minor":1000,"method":"cash","periods":1}')->>'id' as cash_wish \gset
select set_config('test.cash_wish',:'cash_wish',true),set_config('test.archived_card',:'paid_card',true);
do $$declare failed boolean:=false;begin
 begin perform public.salary_command(gen_random_uuid(),'wish_approve',jsonb_build_object('id',current_setting('test.cash_wish'),'month','2027-01-01','method','visa','card_id',current_setting('test.archived_card')));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'scenario approval cannot bypass archived-card checks by changing a cash wish to credit');
end$$;
select public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Issuer credit settled card","limit_minor":10000,"available_minor":10000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2026-12-10"}')->>'id' as issuer_card \gset
select public.salary_command(gen_random_uuid(),'credit_purchase',jsonb_build_object('card_id',:'issuer_card','title','Original paid purchase','amount_minor',1000))->>'id' as issuer_purchase \gset
select public.salary_command(gen_random_uuid(),'credit_repay',jsonb_build_object('card_id',:'issuer_card','amount_minor',1000,'account_id',:'cash'));
select public.salary_command(gen_random_uuid(),'credit_refund',jsonb_build_object('event_id',:'issuer_purchase','amount_minor',1000));
select public.salary_command(gen_random_uuid(),'credit_purchase',jsonb_build_object('card_id',:'issuer_card','title','Purchase covered by issuer credit','amount_minor',1000));
select public.salary_command(gen_random_uuid(),'card_archive',jsonb_build_object('card_id',:'issuer_card'));
select pg_temp.assert_true((select archived_at is not null from public.accounts where id=:'issuer_card'),'issuer credits covering all remaining dues allow closure at zero actual liability');
select pg_temp.assert_true(not exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or sum(e.amount_minor)<>0),'all management mutations retain balanced journals');
set constraints all immediate;
select public.export_finance()::text as backup \gset
select encode(sha256(convert_to(:'backup','UTF8')),'hex') as digest \gset
select pg_temp.assert_true(:'backup'::jsonb->>'schema_version'='7','archive-aware backups require schema version 7');
reset role;
-- Disposable restore simulation only. Do not execute test fixtures in hosted Supabase.
truncate public.accounts,public.transactions,public.ledger_entries,public.plan_items,public.plan_events,public.obligations,public.payment_schedules,public.obligation_payments,public.card_statements,public.operation_requests,public.import_batches,public.salary_rules,public.salary_overrides,public.salary_preferences,public.credit_profiles,public.credit_events,public.credit_dues,public.credit_applications,public.salary_payments,public.journal_reversals,public.salary_wishlist;
set constraints all deferred;
set local role authenticated;
select public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',:'backup','sha256',:'digest'));
select public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',:'backup','sha256',:'digest'));
select pg_temp.assert_true((select cards_hidden from public.salary_preferences where user_id=auth.uid()) and (select deleted_at is not null from public.salary_wishlist where id=:'wish') and not exists(select 1 from public.schedule_balances where obligation_id=:'corrected_contract'),'fresh version7 restore retains hidden preferences, deleted wishes and cancelled contract state');
set constraints all immediate;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$declare failed boolean:=false;begin
 begin perform public.salary_command(gen_random_uuid(),'card_archive',jsonb_build_object('card_id',current_setting('test.card')));exception when insufficient_privilege then failed:=true;end;
 perform pg_temp.assert_true(failed,'another user cannot delete or archive owner records');
end$$;
rollback;
