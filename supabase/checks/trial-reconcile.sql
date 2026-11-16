-- Read-only administrative checks after a trial; returns booleans, not financial records.
select
 not exists(select 1 from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0) as all_journals_have_two_balanced_entries,
 not exists(select 1 from public.account_balances a where a.balance_minor::numeric<>(select coalesce(sum(e.amount_minor),0) from public.ledger_entries e where e.account_id=a.id)) as balances_reconcile,
 not exists(select 1 from public.ledger_entries e join public.transactions t on t.id=e.transaction_id join public.accounts a on a.id=e.account_id where e.user_id<>t.user_id or e.user_id<>a.user_id) as ownership_reconciles,
 (select count(*)=1 from public.authorized_users) as exactly_one_owner;
