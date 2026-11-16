-- Phase 3: principal lives on the balance sheet, never in repayment expense totals.
alter table public.accounts drop constraint accounts_kind_check;
alter table public.accounts add constraint accounts_kind_check check(kind in('cash','bank','credit_card','income','expense','equity','debt_liability','receivable','association_asset'));
alter table public.transactions drop constraint transactions_kind_check;
alter table public.transactions add constraint transactions_kind_check check(kind in('opening','income','expense','transfer','principal','purchase_credit','association','obligation_opening'));
create table public.obligations (
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),
 title text not null check(length(trim(title)) between 1 and 120),
 kind text not null check(kind in('debt','receivable','installment','association')),
 ledger_account_id uuid not null, amount_minor bigint not null check(amount_minor between 1 and 1000000000000),
 periods integer not null check(periods between 1 and 360), start_date date not null,
 payout_period integer check(payout_period between 1 and 360),created_at timestamptz not null default now(),
 unique(id,user_id),foreign key(ledger_account_id,user_id) references public.accounts(id,user_id),
 check(kind<>'association' or payout_period<=periods and payout_period is not null)
);
create table public.payment_schedules (
 id uuid primary key default gen_random_uuid(),user_id uuid not null,obligation_id uuid not null,
 due_date date not null,direction text not null check(direction in('pay','receive')),
 amount_minor bigint not null check(amount_minor>0),sequence integer not null,
 unique(obligation_id,direction,sequence),unique(id,user_id),
 foreign key(obligation_id,user_id) references public.obligations(id,user_id)
);
create table public.obligation_payments (
 id uuid primary key default gen_random_uuid(),user_id uuid not null,schedule_id uuid not null,
 transaction_id uuid not null unique,amount_minor bigint not null check(amount_minor>0),created_at timestamptz not null default now(),
 foreign key(schedule_id,user_id) references public.payment_schedules(id,user_id),foreign key(transaction_id,user_id) references public.transactions(id,user_id)
);
create table public.card_statements (
 id uuid primary key default gen_random_uuid(),user_id uuid not null,account_id uuid not null,
 start_date date not null,end_date date not null,due_date date not null,closing_minor text not null,included_payment_ids uuid[] not null default '{}',
 created_at timestamptz not null default now(),unique(user_id,account_id,end_date),
 foreign key(account_id,user_id) references public.accounts(id,user_id),check(end_date>=start_date and due_date>end_date)
);
do $$declare t text;begin
 foreach t in array array['obligations','payment_schedules','obligation_payments','card_statements'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy own_records on public.%I for select to authenticated using(user_id=auth.uid() and public.is_owner())',t);
  execute format('revoke all on public.%I from anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
 end loop;
end$$;
create view public.obligation_balances with(security_invoker=true) as
 select o.*,coalesce(sum(e.amount_minor),0)::text balance_minor,
 (case when o.kind in('debt','installment') then greatest(-coalesce(sum(e.amount_minor),0),0) else greatest(coalesce(sum(e.amount_minor),0),0) end)::text outstanding_minor
 from public.obligations o left join public.ledger_entries e on e.account_id=o.ledger_account_id group by o.id;
create view public.schedule_balances with(security_invoker=true) as
 select s.*,o.title,o.kind,coalesce(sum(p.amount_minor),0)::text paid_minor,
 (s.amount_minor-coalesce(sum(p.amount_minor),0))::text remaining_minor
 from public.payment_schedules s join public.obligations o on o.id=s.obligation_id left join public.obligation_payments p on p.schedule_id=s.id group by s.id,o.title,o.kind;
create view public.statement_balances with(security_invoker=true) as
 select s.*,greatest(s.closing_minor::numeric-coalesce((select sum(e.amount_minor) from public.ledger_entries e join public.transactions t on t.id=e.transaction_id where e.account_id=s.account_id and e.amount_minor>0 and t.kind='transfer' and (t.created_at at time zone 'Africa/Cairo')::date>=s.end_date and t.id<>all(s.included_payment_ids)),0),0)::text remaining_minor
 from public.card_statements s;
revoke all on public.obligation_balances,public.schedule_balances,public.statement_balances from anon,authenticated;
grant select on public.obligation_balances,public.schedule_balances,public.statement_balances to authenticated;

-- Internal-only journal constructor. Never callable by an API client.
create function public.obligation_journal(p_key uuid,p_kind text,p_amount bigint,p_debit uuid,p_credit uuid,p_description text) returns uuid
language plpgsql set search_path='' as $$
declare uid uuid:=auth.uid();tid uuid;
begin
 if uid is null or not public.is_owner() or p_amount is null or p_amount<=0 or p_amount>1000000000000 or p_debit=p_credit then raise exception 'Invalid journal';end if;
 if (select count(*) from public.accounts where id in(p_debit,p_credit) and user_id=uid)<>2 then raise exception 'Invalid journal accounts';end if;
 insert into public.transactions(user_id,idempotency_key,request,kind,amount_minor,description,source_id,destination_id)
 values(uid,p_key,jsonb_build_array(p_kind,p_amount,p_debit,p_credit,p_description),p_kind,p_amount,p_description,p_credit,p_debit) returning id into tid;
 insert into public.ledger_entries(user_id,transaction_id,account_id,amount_minor) values(uid,tid,p_debit,p_amount),(uid,tid,p_credit,-p_amount);return tid;
end$$;
revoke all on function public.obligation_journal(uuid,text,bigint,uuid,uuid,text) from public,anon,authenticated;

create function public.obligation_command(p_key uuid,p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();req jsonb;old public.operation_requests%rowtype;id uuid;aid uuid;contra uuid;tid uuid;amount bigint;periods int;i int;first_date date;due date;piece bigint;v_kind text;existing boolean;result jsonb;o public.obligations%rowtype;s public.payment_schedules%rowtype;remaining numeric;balance numeric;v_start_date date;v_end_date date;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_key is null or p_data is null then raise exception 'Invalid request';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));req:=jsonb_build_array('obligation',p_action,p_data);
 select * into old from public.operation_requests where user_id=uid and key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 amount:=(p_data->>'amount_minor')::bigint;
 if p_action='create' then
  v_kind:=p_data->>'kind';periods:=coalesce((p_data->>'periods')::int,1);first_date:=(p_data->>'start_date')::date;existing:=coalesce((p_data->>'existing')::boolean,false);
  if v_kind is null or v_kind not in('debt','receivable','installment','association') or amount is null or amount<=0 or amount>1000000000000 or periods<1 or periods>360 or first_date is null or amount<periods then raise exception 'Invalid obligation';end if;
  insert into public.accounts(user_id,name,kind) values(uid,p_data->>'title',case when v_kind in('debt','installment') then 'debt_liability' when v_kind='receivable' then 'receivable' else 'association_asset' end) returning accounts.id into aid;
  insert into public.obligations(user_id,title,kind,ledger_account_id,amount_minor,periods,start_date,payout_period)
  values(uid,p_data->>'title',v_kind,aid,amount,periods,first_date,(p_data->>'payout_period')::int) returning obligations.id into id;
  if v_kind<>'association' then
   if existing or v_kind='installment' then
    insert into public.accounts(user_id,name,kind) values(uid,case when existing then 'equity' else 'expense' end,case when existing then 'equity' else 'expense' end) on conflict(user_id,kind) where kind in('income','expense','equity') do nothing;
    select accounts.id into contra from public.accounts where user_id=uid and accounts.kind=case when existing then 'equity' else 'expense' end;
   else
    select accounts.id into contra from public.accounts where accounts.id=(p_data->>'account_id')::uuid and user_id=uid and accounts.kind in('cash','bank');
    if contra is null then raise exception 'Cash/bank account required';end if;
   end if;
   tid:=public.obligation_journal(p_key,case when existing then 'obligation_opening' when v_kind='installment' then 'purchase_credit' else 'principal' end,amount,
     case when v_kind='receivable' then aid else contra end,case when v_kind='receivable' then contra else aid end,p_data->>'title');
  end if;
  for i in 1..periods loop
   due:=(date_trunc('month',first_date)+make_interval(months=>i-1))::date;
   due:=due+least(extract(day from first_date)::int-1,extract(day from due+interval '1 month - 1 day')::int-1);
   piece:=case when i=periods then amount-(amount/periods)*(periods-1) else amount/periods end;
   insert into public.payment_schedules(user_id,obligation_id,due_date,direction,amount_minor,sequence) values(uid,id,due,case when v_kind='receivable' then 'receive' else 'pay' end,piece,i);
  end loop;
  if v_kind='association' then
   due:=(date_trunc('month',first_date)+make_interval(months=>(p_data->>'payout_period')::int-1))::date;
   due:=due+least(extract(day from first_date)::int-1,extract(day from due+interval '1 month - 1 day')::int-1);
   insert into public.payment_schedules(user_id,obligation_id,due_date,direction,amount_minor,sequence) values(uid,id,due,'receive',amount,1);
  end if;
  result:=jsonb_build_object('id',id,'transaction_id',tid);
 elsif p_action='settle' then
  select * into s from public.payment_schedules where payment_schedules.id=(p_data->>'schedule_id')::uuid and user_id=uid for update;
  if not found then raise exception 'Schedule unavailable';end if;
  select * into o from public.obligations where obligations.id=s.obligation_id and user_id=uid;
  select remaining_minor::numeric into remaining from public.schedule_balances where schedule_balances.id=s.id;
  select accounts.id into contra from public.accounts where accounts.id=(p_data->>'account_id')::uuid and user_id=uid and accounts.kind in('cash','bank');
  if amount is null or amount<=0 or amount>remaining or contra is null then raise exception 'Invalid settlement';end if;
  tid:=public.obligation_journal(p_key,case when o.kind='association' then 'association' else 'principal' end,amount,case when s.direction='pay' then o.ledger_account_id else contra end,case when s.direction='pay' then contra else o.ledger_account_id end,o.title);
  insert into public.obligation_payments(user_id,schedule_id,transaction_id,amount_minor) values(uid,s.id,tid,amount);
  result:=jsonb_build_object('transaction_id',tid);
 elsif p_action in('statement','repay_card') then
  select accounts.id into aid from public.accounts where accounts.id=(p_data->>'card_id')::uuid and user_id=uid and accounts.kind='credit_card';
  if aid is null then raise exception 'Invalid credit card';end if;
  if p_action='repay_card' then
   select accounts.id into contra from public.accounts where accounts.id=(p_data->>'account_id')::uuid and user_id=uid and accounts.kind in('cash','bank');
   select -balance_minor::numeric into balance from public.account_balances where account_balances.id=aid;
   if contra is null or amount is null or amount<=0 or amount>balance then raise exception 'Invalid repayment';end if;
   tid:=public.post_transaction(p_key,'transfer',amount,contra,aid,'سداد بطاقة ائتمان');result:=jsonb_build_object('transaction_id',tid);
  else
   v_start_date:=(p_data->>'start_date')::date;v_end_date:=(p_data->>'end_date')::date;
   if v_start_date is null or v_end_date is null or v_end_date> (now() at time zone 'Africa/Cairo')::date or exists(select 1 from public.card_statements cs where cs.account_id=aid and daterange(cs.start_date,cs.end_date,'[]') && daterange(v_start_date,v_end_date,'[]')) then raise exception 'Invalid or overlapping statement period';end if;
   select greatest(-coalesce(sum(e.amount_minor),0),0) into balance from public.ledger_entries e join public.transactions t on t.id=e.transaction_id where e.account_id=aid and (t.created_at at time zone 'Africa/Cairo')::date<=v_end_date;
   insert into public.card_statements(user_id,account_id,start_date,end_date,due_date,closing_minor,included_payment_ids) values(uid,aid,v_start_date,v_end_date,(p_data->>'due_date')::date,balance::text,array(select t.id from public.transactions t join public.ledger_entries e on e.transaction_id=t.id where e.account_id=aid and e.amount_minor>0 and t.kind='transfer' and (t.created_at at time zone 'Africa/Cairo')::date<=v_end_date)) returning card_statements.id into id;result:=jsonb_build_object('id',id);
  end if;
 else raise exception 'Unknown obligation action';end if;
 insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,req,result);return result;
end$$;
revoke all on function public.obligation_command(uuid,text,jsonb) from public,anon;
grant execute on function public.obligation_command(uuid,text,jsonb) to authenticated;
