-- Phase 4: read-only, exact server-side analytics from ledger entries.
create function public.finance_report(p_month date,p_horizon integer default 6,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();today date:=(now() at time zone 'Africa/Cairo')::date;month_end date;current_month date;cash numeric;cards numeric;debt numeric;receivable numeric;association numeric;reserve numeric;requirements numeric;due_payments numeric;actual_income numeric;actual_expense numeric;expected_income numeric;expected_expense numeric;forecast jsonb:='[]';cursor_month date;forecast_cash numeric;incoming numeric;outgoing numeric;rec_income numeric;rec_outgoing numeric;daily jsonb;details jsonb;total bigint;i integer;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_month is null or extract(day from p_month)<>1 or p_horizon not between 1 and 24 or p_offset<0 then raise exception 'Invalid reporting period';end if;
 month_end:=(p_month+interval '1 month')::date;current_month:=date_trunc('month',today)::date;
 select coalesce(sum(balance_minor::numeric) filter(where kind in('cash','bank')),0),coalesce(sum(greatest(-balance_minor::numeric,0)) filter(where kind='credit_card'),0) into cash,cards from public.account_balances where user_id=uid;
 select coalesce(sum(outstanding_minor::numeric) filter(where kind in('debt','installment')),0),coalesce(sum(outstanding_minor::numeric) filter(where kind='receivable'),0),coalesce(sum(balance_minor::numeric) filter(where kind='association'),0) into debt,receivable,association from public.obligation_balances where user_id=uid;
 select coalesce(sum(greatest(reserved_minor::numeric,0)) filter(where mode='funded'),0),coalesce(sum(greatest(remaining_minor::numeric-case when mode='funded' then greatest(reserved_minor::numeric,0) else 0 end,0)) filter(where kind<>'income' and priority<=2 and due_date<current_month+interval '1 month'),0) into reserve,requirements from public.plan_balances where user_id=uid and not closed;
 select coalesce(sum(remaining_minor::numeric),0) into due_payments from public.schedule_balances where user_id=uid and direction='pay' and due_date<current_month+interval '1 month';
 select coalesce(-sum(e.amount_minor) filter(where a.kind='income'),0),coalesce(sum(e.amount_minor) filter(where a.kind='expense'),0) into actual_income,actual_expense from public.ledger_entries e join public.accounts a on a.id=e.account_id join public.transactions t on t.id=e.transaction_id where e.user_id=uid and (t.created_at at time zone 'Africa/Cairo')::date>=p_month and (t.created_at at time zone 'Africa/Cairo')::date<month_end;
 select coalesce(sum(amount_minor) filter(where kind='income'),0),coalesce(sum(amount_minor) filter(where kind<>'income'),0) into expected_income,expected_expense from public.plan_items where user_id=uid and month=p_month;
 forecast_cash:=cash;
 for i in 0..p_horizon-1 loop
  cursor_month:=(current_month+make_interval(months=>i))::date;
  select coalesce(sum(remaining_minor::numeric) filter(where kind='income'),0),coalesce(sum(remaining_minor::numeric) filter(where kind<>'income'),0) into incoming,outgoing from public.plan_balances where user_id=uid and not closed and due_date<cursor_month+interval '1 month' and (i=0 or due_date>=cursor_month);
  select incoming+coalesce(sum(remaining_minor::numeric) filter(where direction='receive'),0),outgoing+coalesce(sum(remaining_minor::numeric) filter(where direction='pay'),0) into incoming,outgoing from public.schedule_balances where user_id=uid and due_date<cursor_month+interval '1 month' and (i=0 or due_date>=cursor_month);
  -- Only the latest generated occurrence projects future recurrence; actual occurrences are never duplicated.
  select coalesce(sum(p.base_minor) filter(where p.kind='income'),0),coalesce(sum(p.base_minor) filter(where p.kind<>'income'),0) into rec_income,rec_outgoing from public.plan_items p where p.user_id=uid and p.recurring and not p.closed and p.month<cursor_month and not exists(select 1 from public.plan_items child where child.parent_id=p.id and child.user_id=uid);
  incoming:=incoming+rec_income;outgoing:=outgoing+rec_outgoing+case when i=0 then cards else 0 end;
  forecast_cash:=forecast_cash+incoming-outgoing;
  forecast:=forecast||jsonb_build_array(jsonb_build_object('month',cursor_month,'incoming_minor',incoming::text,'outgoing_minor',outgoing::text,'closing_cash_minor',forecast_cash::text));
 end loop;
 select coalesce(jsonb_agg(jsonb_build_object('date',d.report_date,'income_minor',d.income::text,'expense_minor',d.expense::text) order by d.report_date),'[]') into daily from (
  select (t.created_at at time zone 'Africa/Cairo')::date as report_date,coalesce(-sum(e.amount_minor) filter(where a.kind='income'),0) income,coalesce(sum(e.amount_minor) filter(where a.kind='expense'),0) expense
  from public.transactions t join public.ledger_entries e on e.transaction_id=t.id join public.accounts a on a.id=e.account_id
  where t.user_id=uid and a.kind in('income','expense') and (t.created_at at time zone 'Africa/Cairo')::date>=p_month and (t.created_at at time zone 'Africa/Cairo')::date<month_end group by 1
 )d;
 select count(*) into total from public.transactions where user_id=uid and (created_at at time zone 'Africa/Cairo')::date>=p_month and (created_at at time zone 'Africa/Cairo')::date<month_end;
 select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id),'[]') into details from (select id,kind,amount_minor::text,description,created_at,source_id,destination_id from public.transactions where user_id=uid and (created_at at time zone 'Africa/Cairo')::date>=p_month and (created_at at time zone 'Africa/Cairo')::date<month_end order by created_at desc,id limit 100 offset p_offset)t;
 return jsonb_build_object('balance_as_of',today,'month',p_month,'cash_minor',cash::text,'card_liability_minor',cards::text,'debt_minor',debt::text,'receivable_minor',receivable::text,'association_net_minor',association::text,
 'net_worth_minor',(cash-cards-debt+receivable+association)::text,'reserved_minor',reserve::text,'unreserved_requirements_minor',requirements::text,'due_principal_minor',due_payments::text,
 'safe_to_spend_minor',(cash-cards-reserve-requirements-due_payments)::text,
 'actual_income_minor',actual_income::text,'actual_expense_minor',actual_expense::text,'actual_surplus_minor',(actual_income-actual_expense)::text,
 'expected_income_minor',expected_income::text,'expected_expense_minor',expected_expense::text,'expected_surplus_minor',(expected_income-expected_expense)::text,
 'forecast',forecast,'daily',daily,'transactions',details,'transaction_count',total);
end$$;
revoke all on function public.finance_report(date,integer,integer) from public,anon;
grant execute on function public.finance_report(date,integer,integer) to authenticated;
