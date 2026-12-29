-- COMPLETE GUARDED MIGRATION 006. Run the ENTIRE file in the EXISTING project.
-- Do not run on a partial schema; diagnose-salary-migration.sql must show all false.
-- No table reset, Auth modification or financial-record deletion is performed.
BEGIN;
DO $migration_guard$
declare found_objects integer; checks jsonb; item record;
begin

 with objects(present) as (
  select to_regclass('public.'||n) is not null from unnest(array['salary_rules','salary_overrides','salary_preferences','credit_profiles','credit_events','credit_dues','credit_applications','salary_payments','journal_reversals','salary_wishlist','credit_due_state','credit_profile_state']) n
  union all select to_regprocedure('public.'||n) is not null from unnest(array['billing_date(date,integer,integer,integer)','reverse_journal(uuid,uuid)','salary_occurrences(date)','make_credit_schedule(uuid,bigint,integer,date,integer)','credit_mutate(uuid,text,jsonb)','salary_command(uuid,text,jsonb)','salary_snapshot(date,jsonb)','sync_salary_legacy(uuid)','plan_into_salary()','plan_command_legacy(uuid,text,jsonb)','obligation_command_legacy(uuid,text,jsonb)']) n
  union all select exists(select 1 from pg_trigger where tgrelid=to_regclass('public.plan_items') and tgname='salary_legacy_insert' and not tgisinternal)
 ) select count(*) filter(where present) into found_objects from objects;
 if found_objects<>0 then raise exception 'Migration 006 objects already exist (%). Nothing changed; run diagnose-salary-migration.sql and inspect the results before recovery.',found_objects;end if;
 select to_jsonb(c) into checks from (-- Read-only administrator preflight for the EXISTING project before migration 006.
-- All six booleans must be true. This does not return private records or change data.
select
 current_setting('server_version_num')::integer>=150000 as postgres_version_ok,
 has_schema_privilege(current_user,'public','CREATE') as migration_permissions_ok,
 (select count(*)=1 from public.authorized_users)
 and (select count(*)=1 from public.authorized_users o join auth.users u on u.id=o.user_id where u.email_confirmed_at is not null) as existing_owner_ok,
 to_regprocedure('public.plan_command(uuid,text,jsonb)') is not null
 and to_regprocedure('public.obligation_command(uuid,text,jsonb)') is not null
 and to_regprocedure('public.assert_financial_integrity(uuid)') is not null as migration_prerequisites_present,
 not exists(select 1 from (values('salary_rules'),('salary_overrides'),('salary_preferences'),('credit_profiles'),('credit_events'),('credit_dues'),('credit_applications'),('salary_payments'),('journal_reversals'),('salary_wishlist'))n(name) where to_regclass('public.'||n.name) is not null)
 and to_regprocedure('public.salary_command(uuid,text,jsonb)') is null as migration_006_not_applied,
 not exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0) as existing_journals_balanced) c;
 for item in select * from jsonb_each(checks) loop
  if item.value is distinct from 'true'::jsonb then raise exception 'Migration preflight failed: %. Nothing changed.',item.key;end if;
 end loop;
end $migration_guard$;

-- Fingerprint existing accounts in Auth and the owner allowlist, without exporting them.
CREATE TEMP TABLE my_money_006_auth_guard ON COMMIT DROP AS
select (select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u) users_hash,
       (select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.user_id)::text,'[]')) from public.authorized_users o) owners_hash;

-- BEGIN ORIGINAL MIGRATION (unchanged).
-- Salary-first planner. Additive upgrade: no financial records or Auth users are deleted.
create table public.salary_rules (
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),series_id uuid not null,
 effective_from date not null,effective_to date,archived boolean not null default false,
 title text not null check(length(trim(title)) between 1 and 120),kind text not null check(kind in('income','obligation','optional')),
 income_type text not null default 'additional' check(income_type in('salary','bonus','incentive','additional')),
 amount_minor bigint not null check(amount_minor between 0 and 1000000000000),base_minor bigint not null default 0,
 recurring boolean not null default false,essential boolean not null default true,emoji text not null default '📌' check(length(emoji)<=16),
 method text not null default 'cash' check(method in('cash','visa','credit')),card_id uuid,periods integer not null default 1 check(periods between 1 and 120),due_day integer not null default 1 check(due_day between 1 and 31),
 legacy_plan_id uuid unique references public.plan_items(id),created_at timestamptz not null default now(),unique(id,user_id),
 foreign key(card_id,user_id) references public.accounts(id,user_id),check(extract(day from effective_from)=1 and (effective_to is null or effective_to>=effective_from)),check(kind<>'income' or method='cash')
);
create table public.salary_overrides (
 user_id uuid not null,series_id uuid not null,month date not null,patch jsonb not null,
 primary key(user_id,series_id,month),check(extract(day from month)=1)
);
create table public.salary_preferences(user_id uuid primary key references auth.users(id),buffer_minor bigint not null default 0 check(buffer_minor between 0 and 1000000000000));
create table public.credit_profiles (
 card_id uuid primary key,user_id uuid not null,bank text not null default '' check(length(bank)<=100),limit_minor bigint not null check(limit_minor between 1 and 1000000000000),
 statement_day integer not null check(statement_day between 1 and 31),due_day integer not null check(due_day between 1 and 31),due_offset integer not null check(due_offset between 0 and 3),
 opening_minor bigint not null check(opening_minor>=0),opening_due date not null,advance_fee_minor bigint not null default 0 check(advance_fee_minor>=0),advance_fee_bps integer not null default 0 check(advance_fee_bps between 0 and 10000),advance_interest_minor bigint not null default 0 check(advance_interest_minor>=0),
 created_at timestamptz not null default now(),unique(card_id,user_id),foreign key(card_id,user_id) references public.accounts(id,user_id)
);
create table public.credit_events (
 id uuid primary key default gen_random_uuid(),user_id uuid not null,card_id uuid not null,
 kind text not null check(kind in('purchase','installment','cash_advance','repayment','refund','opening','correction')),
 title text not null check(length(trim(title)) between 1 and 120),amount_minor bigint not null check(amount_minor between 0 and 1000000000000),original_minor bigint not null,
 fee_minor bigint not null default 0,event_date date not null,periods integer not null default 1,first_due date,
 legacy_obligation_id uuid,reference_id uuid,transaction_id uuid unique,fee_transaction_id uuid unique,cancelled boolean not null default false,
 created_at timestamptz not null default now(),unique(id,user_id),
 foreign key(card_id,user_id) references public.credit_profiles(card_id,user_id),foreign key(reference_id,user_id) references public.credit_events(id,user_id),foreign key(legacy_obligation_id,user_id) references public.obligations(id,user_id),
 foreign key(transaction_id,user_id) references public.transactions(id,user_id),foreign key(fee_transaction_id,user_id) references public.transactions(id,user_id)
);
create table public.credit_dues (
 id uuid primary key default gen_random_uuid(),user_id uuid not null,event_id uuid not null,due_date date not null,amount_minor bigint not null check(amount_minor>0),sequence integer not null,
 unique(id,user_id),unique(event_id,sequence),foreign key(event_id,user_id) references public.credit_events(id,user_id)
);
create table public.credit_applications (
 id uuid primary key default gen_random_uuid(),user_id uuid not null,event_id uuid not null,due_id uuid,
 kind text not null check(kind in('payment','refund','reschedule')),due_month date,amount_minor bigint not null check(amount_minor>0),
 foreign key(event_id,user_id) references public.credit_events(id,user_id),foreign key(due_id,user_id) references public.credit_dues(id,user_id)
);
create table public.salary_payments (
 id uuid primary key default gen_random_uuid(),user_id uuid not null,series_id uuid not null,month date not null check(extract(day from month)=1),
 amount_minor bigint not null check(amount_minor>=0),target_minor bigint not null check(target_minor>0),snapshot jsonb not null,
 transaction_id uuid unique,card_event_id uuid,owns_card_event boolean not null default true,voided boolean not null default false,created_at timestamptz not null default now(),
 foreign key(transaction_id,user_id) references public.transactions(id,user_id),foreign key(card_event_id,user_id) references public.credit_events(id,user_id)
);
create unique index salary_active_card_link on public.salary_payments(card_event_id) where not voided;
create table public.journal_reversals (
 user_id uuid not null,original_id uuid primary key,reversal_id uuid unique not null,created_at timestamptz not null default now(),
 foreign key(original_id,user_id) references public.transactions(id,user_id),foreign key(reversal_id,user_id) references public.transactions(id,user_id)
);
create table public.salary_wishlist (
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),title text not null check(length(trim(title)) between 1 and 120),
 emoji text not null default '✨',amount_minor bigint not null check(amount_minor between 1 and 1000000000000),method text not null check(method in('cash','visa','credit')),card_id uuid,periods integer not null default 1 check(periods between 1 and 120),
 approved_series_id uuid,approved_month date,created_at timestamptz not null default now(),unique(id,user_id),foreign key(card_id,user_id) references public.accounts(id,user_id)
);
do $$declare t text;begin
 foreach t in array array['salary_rules','salary_overrides','salary_preferences','credit_profiles','credit_events','credit_dues','credit_applications','salary_payments','journal_reversals','salary_wishlist'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('create policy own_salary_data on public.%I for select to authenticated using(user_id=auth.uid() and public.is_owner())',t);
 execute format('revoke all on public.%I from anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 end loop;
end$$;
-- Preserve existing planning identities and monthly history; do not title-deduplicate unrelated items.
with recursive roots as(
 select id,id root from public.plan_items where parent_id is null
 union all select p.id,r.root from public.plan_items p join roots r on p.parent_id=r.id
)
insert into public.salary_rules(id,user_id,series_id,effective_from,effective_to,title,kind,amount_minor,base_minor,recurring,essential,due_day,legacy_plan_id)
select p.id,p.user_id,r.root,p.month,
 case when not p.recurring or p.closed then p.month else (select min(c.month)-interval '1 month' from public.plan_items c where c.parent_id=p.id)::date end,
 p.title,case when p.kind='income' then 'income' when p.priority=3 or p.kind='purchase' then 'optional' else 'obligation' end,
 p.amount_minor,p.base_minor,p.recurring,p.priority<=2,extract(day from p.due_date)::int,p.id
from public.plan_items p join roots r on r.id=p.id;

alter table public.transactions drop constraint transactions_kind_check;
alter table public.transactions add constraint transactions_kind_check check(kind in('opening','income','expense','transfer','principal','purchase_credit','association','obligation_opening','reversal','card_refund','balance_adjustment'));

create function public.billing_date(p_date date,p_close integer,p_day integer,p_offset integer) returns date language plpgsql immutable set search_path='' as $$
declare m date;closing date;due date;
begin
 if p_date is null or p_close not between 1 and 31 or p_day not between 1 and 31 or p_offset not between 0 and 3 then raise exception 'Invalid billing rule';end if;
 m:=date_trunc('month',p_date)::date;closing:=m+least(p_close,extract(day from m+interval '1 month - 1 day')::int)-1;
 if p_date>closing then m:=(m+interval '1 month')::date;end if;
 m:=(m+make_interval(months=>p_offset))::date;due:=m+least(p_day,extract(day from m+interval '1 month - 1 day')::int)-1;
 if due<p_date then raise exception 'Due date precedes purchase; change billing offset or override';end if;return due;
end$$;
revoke all on function public.billing_date(date,integer,integer,integer) from public;
grant execute on function public.billing_date(date,integer,integer,integer) to authenticated;

create function public.reverse_journal(p_key uuid,p_transaction uuid) returns uuid language plpgsql set search_path='' as $$
declare t public.transactions%rowtype;tid uuid;uid uuid:=auth.uid();
begin
 select * into t from public.transactions where id=p_transaction and user_id=uid;
 if not found or exists(select 1 from public.journal_reversals where original_id=t.id or reversal_id=t.id) then raise exception 'Journal unavailable for reversal';end if;
 insert into public.transactions(user_id,idempotency_key,request,kind,amount_minor,description,source_id,destination_id)
 values(uid,p_key,jsonb_build_array('reverse',t.id),'reversal',t.amount_minor,'عكس: '||left(t.description,200),t.destination_id,t.source_id) returning id into tid;
 insert into public.ledger_entries(user_id,transaction_id,account_id,amount_minor) select uid,tid,account_id,-amount_minor from public.ledger_entries where transaction_id=t.id;
 insert into public.journal_reversals(user_id,original_id,reversal_id) values(uid,t.id,tid);return tid;
end$$;
revoke all on function public.reverse_journal(uuid,uuid) from public,anon,authenticated;

create view public.credit_due_state with(security_invoker=true) as
select d.*,e.card_id,e.title,e.kind,e.cancelled,
 greatest(d.amount_minor-coalesce(sum(a.amount_minor) filter(where not ae.cancelled and a.kind in('refund','reschedule')),0),0)::text gross_minor,
 coalesce(sum(a.amount_minor) filter(where not ae.cancelled and a.kind='payment'),0)::text paid_minor,
 greatest(d.amount_minor-coalesce(sum(a.amount_minor) filter(where not ae.cancelled),0),0)::text remaining_minor
from public.credit_dues d join public.credit_events e on e.id=d.event_id left join public.credit_applications a on a.due_id=d.id left join public.credit_events ae on ae.id=a.event_id group by d.id,e.id;
create view public.credit_profile_state with(security_invoker=true) as
select p.*,a.name,b.balance_minor,(p.limit_minor+b.balance_minor::numeric)::text available_minor,
 greatest(p.opening_minor-coalesce((select sum(e.amount_minor) from public.credit_events e where e.card_id=p.card_id and e.kind='opening' and not e.cancelled),0),0)::text unallocated_gross_minor,
 greatest(p.opening_minor-coalesce((select sum(e.amount_minor) from public.credit_events e where e.card_id=p.card_id and e.kind='opening' and not e.cancelled),0)-coalesce((select sum(ca.amount_minor) from public.credit_applications ca join public.credit_events ce on ce.id=ca.event_id where ce.card_id=p.card_id and ca.due_id is null and ca.kind='payment' and not ce.cancelled),0),0)::text unallocated_remaining_minor
from public.credit_profiles p join public.accounts a on a.id=p.card_id join public.account_balances b on b.id=p.card_id;
revoke all on public.credit_due_state,public.credit_profile_state from anon,authenticated;
grant select on public.credit_due_state,public.credit_profile_state to authenticated;

-- Reversals are compensating journals. Preserve original payment rows for audit.
create or replace view public.plan_balances with(security_invoker=true) as
 select p.*,coalesce(sum(e.amount_minor) filter(where action in('spend','receive') and r.original_id is null),0)::text paid_minor,
 (coalesce(sum(e.amount_minor) filter(where action='fund'),0)-coalesce(sum(e.amount_minor) filter(where action='release' or action='spend' and r.original_id is null),0))::text reserved_minor,
 greatest(p.amount_minor-coalesce(sum(e.amount_minor) filter(where action in('spend','receive') and r.original_id is null),0),0)::text remaining_minor
 from public.plan_items p left join public.plan_events e on e.item_id=p.id left join public.journal_reversals r on r.original_id=e.transaction_id group by p.id;
create or replace view public.schedule_balances with(security_invoker=true) as
 select s.*,o.title,o.kind,coalesce(sum(p.amount_minor) filter(where r.original_id is null),0)::text paid_minor,
 (s.amount_minor-coalesce(sum(p.amount_minor) filter(where r.original_id is null),0))::text remaining_minor
 from public.payment_schedules s join public.obligations o on o.id=s.obligation_id left join public.obligation_payments p on p.schedule_id=s.id left join public.journal_reversals r on r.original_id=p.transaction_id group by s.id,o.title,o.kind;

create or replace view public.statement_balances with(security_invoker=true) as
 select s.*,greatest(s.closing_minor::numeric-coalesce((select sum(e.amount_minor) from public.ledger_entries e join public.transactions t on t.id=e.transaction_id where e.account_id=s.account_id and e.amount_minor>0 and t.kind='transfer' and (t.created_at at time zone 'Africa/Cairo')::date>=s.end_date and t.id<>all(s.included_payment_ids) and not exists(select 1 from public.journal_reversals j where j.original_id=t.id)),0),0)::text remaining_minor
 from public.card_statements s;

create function public.salary_occurrences(p_month date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();sid uuid;r public.salary_rules%rowtype;patch jsonb;snapshot jsonb;item jsonb;items jsonb:='[]';expected numeric;actual numeric;settled numeric;legacy_paid numeric;closed boolean;d date;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_month is null or extract(day from p_month)<>1 then raise exception 'Invalid month';end if;
 for sid in select distinct sr.series_id from public.salary_rules sr where sr.user_id=uid and (not sr.archived and sr.effective_from<=p_month and (sr.effective_to is null or sr.effective_to>=p_month) or exists(select 1 from public.salary_payments p where p.series_id=sr.series_id and p.user_id=uid and p.month=p_month)) loop
  select * into r from public.salary_rules where user_id=uid and series_id=sid order by (not archived and effective_from<=p_month and (effective_to is null or effective_to>=p_month)) desc,effective_from desc,created_at desc limit 1;
  select p.snapshot into snapshot from public.salary_payments p left join public.journal_reversals j on j.original_id=p.transaction_id left join public.credit_events c on c.id=p.card_event_id where p.user_id=uid and p.series_id=sid and p.month=p_month and not p.voided and j.original_id is null and coalesce(c.cancelled,false)=false order by p.created_at,p.id limit 1;
  if snapshot is null and (r.archived or r.effective_from>p_month or r.effective_to<p_month) then continue;end if;
  select o.patch into patch from public.salary_overrides o where o.user_id=uid and o.series_id=sid and o.month=p_month;
  item:=coalesce(snapshot,to_jsonb(r)||jsonb_build_object('amount_minor',case when r.recurring and p_month>r.effective_from and r.base_minor>0 then r.base_minor else r.amount_minor end)||coalesce(patch,'{}'));
  if coalesce((item->>'skip')::boolean,false) then continue;end if;
  expected:=(item->>'amount_minor')::numeric;legacy_paid:=0;closed:=false;
  if r.legacy_plan_id is not null and r.effective_from=p_month then
   select paid_minor::numeric,p.closed into legacy_paid,closed from public.plan_balances p where p.id=r.legacy_plan_id;
  end if;
  select coalesce(sum(p.amount_minor),0)+coalesce(legacy_paid,0),coalesce(sum(p.target_minor),0)+coalesce(legacy_paid,0) into actual,settled from public.salary_payments p left join public.journal_reversals j on j.original_id=p.transaction_id left join public.credit_events ce on ce.id=p.card_event_id where p.user_id=uid and p.series_id=sid and p.month=p_month and not p.voided and j.original_id is null and coalesce(ce.cancelled,false)=false;
  d:=p_month+least((item->>'due_day')::int,extract(day from p_month+interval '1 month - 1 day')::int)-1;
  items:=items||jsonb_build_array(item||jsonb_build_object('series_id',sid,'month',p_month,'due_date',d,'amount_minor',expected::text,'paid_minor',actual::text,'settled_minor',settled::text,'remaining_minor',(case when closed then 0 else greatest(expected-settled,0) end)::text,'effective_income_minor',(greatest(expected-settled,0)+actual)::text,'effective_cash_minor',(greatest(expected-settled,0)+actual)::text,'closed',closed));
 end loop;return items;
end$$;
revoke all on function public.salary_occurrences(date) from public,anon;
grant execute on function public.salary_occurrences(date) to authenticated;

create function public.make_credit_schedule(p_event uuid,p_amount bigint,p_periods integer,p_first date,p_start integer default 0) returns void language plpgsql set search_path='' as $$
declare i integer;m date;piece bigint;
begin
 if p_amount=0 then return;end if;
 if p_periods is null or p_periods not between 1 and 120 or p_first is null or p_amount<p_periods then raise exception 'Invalid installment schedule';end if;
 for i in 1..p_periods loop
  m:=(date_trunc('month',p_first)+make_interval(months=>i-1))::date;
  piece:=case when i=p_periods then p_amount-(p_amount/p_periods)*(p_periods-1) else p_amount/p_periods end;
  insert into public.credit_dues(user_id,event_id,due_date,amount_minor,sequence) values(auth.uid(),p_event,m+least(extract(day from p_first)::int,extract(day from m+interval '1 month - 1 day')::int)-1,piece,p_start+i);
 end loop;
end$$;
revoke all on function public.make_credit_schedule(uuid,bigint,integer,date,integer) from public,anon,authenticated;

create function public.credit_mutate(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql set search_path='' as $$
declare uid uuid:=auth.uid();p public.credit_profiles%rowtype;e public.credit_events%rowtype;d record;amount bigint;fee bigint;interest bigint;total bigint;balance numeric;available numeric;card uuid;id uuid;tid uuid;ftid uuid;contra uuid;cash uuid;first_due date;event_date date;periods int;leftover bigint;part bigint;paid bigint;refunded bigint;past_due bigint;next_sequence int;delta bigint;v_kind text;from_date date;
begin
 amount:=(p_data->>'amount_minor')::bigint;card:=(p_data->>'card_id')::uuid;
 if (p_data->>'date')::date>(now() at time zone 'Africa/Cairo')::date then raise exception 'Use a planned purchase for a future operation';end if;
 if p_action='credit_configure' then
  if (p_data->>'limit_minor')::bigint is null or (p_data->>'limit_minor')::bigint<=0 or (not exists(select 1 from public.credit_profiles where card_id=card and user_id=uid) and ((p_data->>'available_minor')::bigint is null or (p_data->>'available_minor')::bigint not between 0 and (p_data->>'limit_minor')::bigint)) then raise exception 'Invalid limit or available credit';end if;
  if (p_data->>'due_offset')::int=0 and (p_data->>'due_day')::int<(p_data->>'statement_day')::int then raise exception 'Due day requires a later month';end if;
  if card is null then
   tid:=public.post_transaction(p_key,'opening',(p_data->>'limit_minor')::bigint-(p_data->>'available_minor')::bigint,null,null,'',p_data->>'name','credit_card');
   select destination_id into card from public.transactions where transactions.id=tid;
  end if;
  if not exists(select 1 from public.accounts where accounts.id=card and user_id=uid and accounts.kind='credit_card') then raise exception 'Card unavailable';end if;
  select * into p from public.credit_profiles where card_id=card and user_id=uid;
  select -balance_minor::numeric into balance from public.account_balances where account_balances.id=card;
  if found and p.card_id is not null then
   -- Updating billing/limit does not overwrite actual balance or prior availability.
   if p_data->>'name' is not null then update public.accounts set name=trim(p_data->>'name') where accounts.id=card and user_id=uid;end if;
   update public.credit_profiles set bank=coalesce(p_data->>'bank',''),limit_minor=(p_data->>'limit_minor')::bigint,statement_day=(p_data->>'statement_day')::int,due_day=(p_data->>'due_day')::int,due_offset=(p_data->>'due_offset')::int,advance_fee_minor=coalesce((p_data->>'advance_fee_minor')::bigint,0),advance_fee_bps=coalesce((p_data->>'advance_fee_bps')::int,0),advance_interest_minor=coalesce((p_data->>'advance_interest_minor')::bigint,0) where card_id=card;
  else
   total:=(p_data->>'limit_minor')::bigint-(p_data->>'available_minor')::bigint;
   delta:=total-balance;
   if delta<>0 then
    insert into public.accounts(user_id,name,kind) values(uid,'equity','equity') on conflict(user_id,kind) where kind in('income','expense','equity') do nothing;
    select accounts.id into contra from public.accounts where user_id=uid and accounts.kind='equity';
    tid:=public.obligation_journal(case when tid is null then p_key else gen_random_uuid() end,'balance_adjustment',abs(delta),case when delta>0 then contra else card end,case when delta>0 then card else contra end,'مطابقة رصيد افتتاحي للبطاقة');
   end if;
   insert into public.credit_profiles(card_id,user_id,bank,limit_minor,statement_day,due_day,due_offset,opening_minor,opening_due,advance_fee_minor,advance_fee_bps,advance_interest_minor)
   values(card,uid,coalesce(p_data->>'bank',''),(p_data->>'limit_minor')::bigint,(p_data->>'statement_day')::int,(p_data->>'due_day')::int,(p_data->>'due_offset')::int,total,(p_data->>'opening_due')::date,coalesce((p_data->>'advance_fee_minor')::bigint,0),coalesce((p_data->>'advance_fee_bps')::int,0),coalesce((p_data->>'advance_interest_minor')::bigint,0));
  end if;
  return jsonb_build_object('id',card);
 end if;
 if p_action in('credit_refund','credit_cancel','credit_correct') then
  select * into e from public.credit_events where credit_events.id=(p_data->>'event_id')::uuid and user_id=uid for update;
  if not found or e.cancelled then raise exception 'Operation unavailable';end if;card:=e.card_id;
 end if;
 select * into p from public.credit_profiles where card_id=card and user_id=uid;
 if not found then raise exception 'Configure this credit card first';end if;
 select p.limit_minor+balance_minor::numeric,-balance_minor::numeric into available,balance from public.account_balances where account_balances.id=card;
 if p_action='credit_cancel' then
  if e.kind='correction' or exists(select 1 from public.credit_events where reference_id=e.id and kind='refund' and not cancelled) then raise exception 'Reverse dependent refunds first';end if;
  for d in select * from public.credit_events where reference_id=e.id and kind='correction' and not cancelled order by created_at desc loop
   if d.transaction_id is not null then perform public.reverse_journal(gen_random_uuid(),d.transaction_id);end if;
   update public.credit_events set cancelled=true where credit_events.id=d.id;
  end loop;
  if e.transaction_id is not null then tid:=public.reverse_journal(p_key,e.transaction_id);end if;
  if e.fee_transaction_id is not null then ftid:=public.reverse_journal(gen_random_uuid(),e.fee_transaction_id);end if;
  update public.credit_events set cancelled=true where credit_events.id=e.id;
  return jsonb_build_object('id',e.id,'transaction_id',tid);
 end if;
 if amount is null or amount<1 or amount>1000000000000 then raise exception 'Invalid amount';end if;
 if p_action='credit_refund' then
  if e.kind not in('purchase','installment') then raise exception 'Refund requires a purchase';end if;
  select coalesce(sum(amount_minor),0) into refunded from public.credit_events where reference_id=e.id and kind='refund' and not cancelled;
  if amount>e.amount_minor-refunded then raise exception 'Refund exceeds purchase';end if;
  insert into public.accounts(user_id,name,kind) values(uid,'expense','expense') on conflict(user_id,kind) where kind in('income','expense','equity') do nothing;
  select accounts.id into contra from public.accounts where user_id=uid and accounts.kind='expense';
  tid:=public.obligation_journal(p_key,'card_refund',amount,card,contra,'استرداد: '||left(e.title,100));
  insert into public.credit_events(user_id,card_id,kind,title,amount_minor,original_minor,event_date,reference_id,transaction_id) values(uid,card,'refund',e.title,amount,amount,coalesce((p_data->>'date')::date,(now() at time zone 'Africa/Cairo')::date),e.id,tid) returning credit_events.id into id;
  leftover:=amount;
  for d in select * from public.credit_due_state where event_id=e.id and not cancelled order by due_date desc,sequence desc loop
   part:=least(leftover,d.remaining_minor::bigint);if part>0 then insert into public.credit_applications(user_id,event_id,due_id,kind,amount_minor) values(uid,id,d.id,'refund',part);leftover:=leftover-part;end if;exit when leftover=0;
  end loop;
  return jsonb_build_object('id',id);
 elsif p_action='credit_correct' then
  if e.kind not in('purchase','installment','opening') then raise exception 'Only purchase schedules may be corrected';end if;
  if e.kind='opening' and amount<>e.amount_minor then raise exception 'Opening allocation principal cannot be changed here';end if;
  from_date:=(p_data->>'from_month')::date;
  if from_date is null or extract(day from from_date)<>1 then raise exception 'Select a correction month';end if;
  select coalesce(sum(paid_minor::bigint),0),coalesce(sum(remaining_minor::bigint) filter(where due_date<from_date),0) into paid,past_due from public.credit_due_state where event_id=e.id;
  select coalesce(sum(amount_minor),0) into refunded from public.credit_events where reference_id=e.id and kind='refund' and not cancelled;
  if amount<paid+refunded+past_due then raise exception 'Cannot rewrite paid or prior overdue history';end if;
  delta:=amount-e.amount_minor;
  if delta>available then raise exception 'Insufficient credit';end if;
  if delta>0 then tid:=public.post_transaction(p_key,'expense',delta,card,null,'تصحيح شراء: '||left(e.title,100));
  elsif delta<0 then
   select accounts.id into contra from public.accounts where user_id=uid and accounts.kind='expense';
   tid:=public.obligation_journal(p_key,'card_refund',-delta,card,contra,'تصحيح شراء: '||left(e.title,100));
  end if;
  insert into public.credit_events(user_id,card_id,kind,title,amount_minor,original_minor,event_date,reference_id,transaction_id) values(uid,card,'correction',e.title,abs(delta),e.amount_minor,(now() at time zone 'Africa/Cairo')::date,e.id,tid) returning credit_events.id into id;
  for d in select * from public.credit_due_state where event_id=e.id and due_date>=from_date and remaining_minor::numeric>0 loop
   insert into public.credit_applications(user_id,event_id,due_id,kind,amount_minor) values(uid,id,d.id,'reschedule',d.remaining_minor::bigint);
  end loop;
  select coalesce(max(sequence),0) into next_sequence from public.credit_dues where event_id=e.id;
  first_due:=coalesce((p_data->>'first_due')::date,from_date+least(p.due_day,extract(day from from_date+interval '1 month - 1 day')::int)-1);if first_due<from_date then raise exception 'Correction date precedes selected month';end if;
  perform public.make_credit_schedule(e.id,amount-paid-refunded-past_due,coalesce((p_data->>'periods')::int,1),first_due,next_sequence);
  update public.credit_events set amount_minor=amount,periods=coalesce((p_data->>'periods')::int,1) where credit_events.id=e.id;
  return jsonb_build_object('id',id);
 end if;
 event_date:=coalesce((p_data->>'date')::date,(now() at time zone 'Africa/Cairo')::date);
 if event_date>(now() at time zone 'Africa/Cairo')::date then raise exception 'Use a planned purchase for a future operation';end if;
 if p_action='credit_repay' then
  if amount>greatest(balance,0) and not coalesce((p_data->>'allow_credit')::boolean,false) then raise exception 'Payment exceeds outstanding debt';end if;
  select accounts.id into cash from public.accounts where accounts.id=(p_data->>'account_id')::uuid and user_id=uid and accounts.kind in('cash','bank');
  if cash is null then raise exception 'Cash/bank account required';end if;
  tid:=public.post_transaction(p_key,'transfer',amount,cash,card,'سداد بطاقة');
  insert into public.credit_events(user_id,card_id,kind,title,amount_minor,original_minor,event_date,transaction_id) values(uid,card,'repayment','سداد بطاقة',amount,amount,event_date,tid) returning credit_events.id into id;
  leftover:=amount;
  -- Opening unallocated debt retains its nominated due month; repayments are separate applications.
  if p.opening_due<=coalesce((select min(due_date) from public.credit_due_state where card_id=card and not cancelled and remaining_minor::numeric>0),p.opening_due) then
   select least(leftover,unallocated_remaining_minor::bigint) into part from public.credit_profile_state where card_id=card;
   if part>0 then insert into public.credit_applications(user_id,event_id,kind,due_month,amount_minor) values(uid,id,'payment',p.opening_due,part);leftover:=leftover-part;end if;
  end if;
  for d in select cs.* from public.credit_due_state cs where cs.card_id=card and not cs.cancelled and cs.remaining_minor::numeric>0 order by cs.due_date,cs.sequence,cs.id loop
   part:=least(leftover,d.remaining_minor::bigint);if part>0 then insert into public.credit_applications(user_id,event_id,due_id,kind,amount_minor) values(uid,id,d.id,'payment',part);leftover:=leftover-part;end if;exit when leftover=0;
  end loop;
  if leftover>0 then select least(leftover,unallocated_remaining_minor::bigint) into part from public.credit_profile_state where card_id=card;if part>0 then insert into public.credit_applications(user_id,event_id,kind,due_month,amount_minor) values(uid,id,'payment',p.opening_due,part);end if;end if;
  return jsonb_build_object('id',id);
 end if;
 if p_action='credit_opening' then
  select unallocated_remaining_minor::numeric into balance from public.credit_profile_state where card_id=card;
  if amount>balance then raise exception 'Opening allocation exceeds unallocated debt';end if;
  v_kind:='opening';total:=amount;fee:=0;
  if nullif(p_data->>'legacy_obligation_id','') is not null then
   if not exists(select 1 from public.obligation_balances o where o.id=nullif(p_data->>'legacy_obligation_id','')::uuid and o.user_id=uid and o.kind='installment' and o.outstanding_minor::numeric=amount) or exists(select 1 from public.credit_events where legacy_obligation_id=nullif(p_data->>'legacy_obligation_id','')::uuid and not cancelled) then raise exception 'Select the exact remaining legacy installment';end if;
   insert into public.accounts(user_id,name,kind) values(uid,'equity','equity') on conflict(user_id,kind) where kind in('income','expense','equity') do nothing;
   select accounts.id into contra from public.accounts where user_id=uid and accounts.kind='equity';
   select ledger_account_id into cash from public.obligations where obligations.id=nullif(p_data->>'legacy_obligation_id','')::uuid and user_id=uid;
   tid:=public.obligation_journal(p_key,'balance_adjustment',amount,cash,contra,'نقل رصيد قسط قائم إلى البطاقة');
  end if;
 else
  v_kind:=case when p_action='credit_purchase' then 'purchase' when p_action='credit_installment' then 'installment' when p_action='credit_advance' then 'cash_advance' else null end;
  if v_kind is null then raise exception 'Unknown credit action';end if;
  fee:=case when v_kind='cash_advance' then coalesce((p_data->>'fee_minor')::bigint,p.advance_fee_minor+ceil(amount::numeric*p.advance_fee_bps/10000)::bigint) else 0 end;
  interest:=case when v_kind='cash_advance' then coalesce((p_data->>'interest_minor')::bigint,p.advance_interest_minor) else 0 end;
  if fee<0 or interest<0 then raise exception 'Invalid fee/interest';end if;fee:=fee+interest;total:=amount+fee;
  if total>available then raise exception 'Insufficient available credit';end if;
  if v_kind='cash_advance' then
   select accounts.id into cash from public.accounts where accounts.id=(p_data->>'account_id')::uuid and user_id=uid and accounts.kind in('cash','bank');
   if cash is null then raise exception 'Cash destination required';end if;
   tid:=public.obligation_journal(p_key,'principal',amount,cash,card,'سحب نقدي: '||left(p_data->>'title',100));
   if fee>0 then ftid:=public.post_transaction(gen_random_uuid(),'expense',fee,card,null,'رسوم وفائدة السحب');end if;
  else tid:=public.post_transaction(p_key,'expense',total,card,null,p_data->>'title');end if;
 end if;
 periods:=case when v_kind in('installment','opening') then coalesce((p_data->>'periods')::int,1) else 1 end;
 first_due:=coalesce((p_data->>'first_due')::date,case when v_kind='cash_advance' then event_date else public.billing_date(event_date,p.statement_day,p.due_day,p.due_offset) end);
 if first_due<event_date and v_kind<>'opening' then raise exception 'Due date precedes operation';end if;
 insert into public.credit_events(user_id,card_id,kind,title,amount_minor,original_minor,fee_minor,event_date,periods,first_due,transaction_id,fee_transaction_id,legacy_obligation_id)
 values(uid,card,v_kind,p_data->>'title',total,total,fee,event_date,periods,first_due,tid,ftid,nullif(p_data->>'legacy_obligation_id','')::uuid) returning credit_events.id into id;
 if v_kind='opening' and nullif(p_data->>'legacy_obligation_id','') is not null then
  next_sequence:=0;
  for d in select * from public.schedule_balances where obligation_id=nullif(p_data->>'legacy_obligation_id','')::uuid and user_id=uid and remaining_minor::numeric>0 order by due_date,sequence loop
   next_sequence:=next_sequence+1;insert into public.credit_dues(user_id,event_id,due_date,amount_minor,sequence) values(uid,id,d.due_date,d.remaining_minor::bigint,next_sequence);
  end loop;
 else perform public.make_credit_schedule(id,total,periods,first_due);end if;return jsonb_build_object('id',id);
end$$;
revoke all on function public.credit_mutate(uuid,text,jsonb) from public,anon,authenticated;

create function public.salary_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();req jsonb;old public.operation_requests%rowtype;r public.salary_rules%rowtype;w public.salary_wishlist%rowtype;pay public.salary_payments%rowtype;item jsonb;data jsonb;result jsonb;id uuid;sid uuid;tid uuid;cid uuid;m date;amount bigint;target bigint;remaining bigint;snapshot jsonb;scope text;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_key is null or p_data is null then raise exception 'Invalid request';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));req:=jsonb_build_array('salary',p_action,p_data);
 select * into old from public.operation_requests where user_id=uid and key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 if p_action like 'credit_%' then result:=public.credit_mutate(p_key,p_action,p_data);
 elsif p_action='buffer' then
  insert into public.salary_preferences(user_id,buffer_minor) values(uid,(p_data->>'amount_minor')::bigint) on conflict(user_id) do update set buffer_minor=excluded.buffer_minor;
  result:='{"saved":true}';
 elsif p_action in('item_create','item_edit','item_skip') then
  m:=(p_data->>'month')::date;if m is null or extract(day from m)<>1 then raise exception 'Select a month';end if;
  data:=p_data;scope:=coalesce(p_data->>'scope','forward');
  if p_action<>'item_create' then
   sid:=(p_data->>'series_id')::uuid;
   select * into r from public.salary_rules where user_id=uid and series_id=sid and not archived and effective_from<=m and (effective_to is null or effective_to>=m) order by effective_from desc limit 1;
   if not found then raise exception 'Budget item unavailable';end if;
   select value into item from jsonb_array_elements(public.salary_occurrences(m)) where value->>'series_id'=sid::text;
   if (item->>'settled_minor')::numeric>0 then raise exception 'Paid history is fixed; reverse payment or choose a future month';end if;
   if p_action='item_skip' then data:=jsonb_build_object('skip',true);scope:='month';
   else data:=to_jsonb(r)||p_data;end if;
  else sid:=gen_random_uuid();end if;
  if p_action<>'item_skip' then
   if length(trim(coalesce(data->>'title',''))) not between 1 and 120 or data->>'kind' is null or data->>'kind' not in('income','obligation','optional') or (data->>'amount_minor')::bigint is null or (data->>'amount_minor')::bigint not between 0 and 1000000000000 or data->>'method' is null or data->>'method' not in('cash','visa','credit') or (data->>'due_day')::int is null or (data->>'due_day')::int not between 1 and 31 or (data->>'periods')::int not between 1 and 120 or length(coalesce(data->>'emoji','📌'))>16 then raise exception 'Invalid budget item';end if;
   if data->>'kind'='income' and data->>'method'<>'cash' then raise exception 'Income must use a cash account';end if;
   if data->>'method'<>'cash' and not exists(select 1 from public.credit_profiles where card_id=(data->>'card_id')::uuid and user_id=uid) then raise exception 'Configured card required';end if;
  end if;
  if scope='month' and p_action<>'item_create' then
   insert into public.salary_overrides(user_id,series_id,month,patch) values(uid,sid,m,data-'id'-'series_id'-'legacy_plan_id'-'user_id'-'effective_from'-'effective_to'-'created_at') on conflict(user_id,series_id,month) do update set patch=excluded.patch;
  else
   if p_action='item_edit' then
    update public.salary_rules set archived=true where user_id=uid and series_id=sid and effective_from>=m;
    update public.salary_rules set effective_to=(m-interval '1 month')::date where user_id=uid and series_id=sid and not archived and effective_from<m and (effective_to is null or effective_to>=m);
   end if;
   if data->>'income_type'='salary' and exists(select 1 from public.salary_rules where user_id=uid and series_id<>sid and income_type='salary' and not archived and (effective_to is null or effective_to>=m)) then raise exception 'Edit the existing base salary instead of duplicating it';end if;
   insert into public.salary_rules(user_id,series_id,effective_from,effective_to,title,kind,income_type,amount_minor,base_minor,recurring,essential,emoji,method,card_id,periods,due_day)
   values(uid,sid,m,case when coalesce((data->>'recurring')::boolean,false) then null else m end,trim(data->>'title'),data->>'kind',coalesce(data->>'income_type','additional'),(data->>'amount_minor')::bigint,(data->>'amount_minor')::bigint,coalesce((data->>'recurring')::boolean,false),coalesce((data->>'essential')::boolean,true),coalesce(data->>'emoji','📌'),data->>'method',(data->>'card_id')::uuid,coalesce((data->>'periods')::int,1),(data->>'due_day')::int) returning salary_rules.id into id;
  end if;result:=jsonb_build_object('id',id,'series_id',sid);
 elsif p_action='pay' then
  m:=(p_data->>'month')::date;sid:=(p_data->>'series_id')::uuid;
  select value into item from jsonb_array_elements(public.salary_occurrences(m)) where value->>'series_id'=sid::text;
  if item is null then raise exception 'Budget item unavailable';end if;
  remaining:=(item->>'remaining_minor')::bigint;amount:=(p_data->>'amount_minor')::bigint;
  if remaining<=0 or amount is null or amount<0 or amount>1000000000000 then raise exception 'Invalid payment';end if;
  target:=case when item->>'kind'='income' then remaining else least(amount,remaining) end;
  if target>remaining or target<=0 or item->>'kind'<>'income' and amount<=0 then raise exception 'Payment exceeds remaining item';end if;
  if item->>'kind'='income' or item->>'method'='cash' then
   if not exists(select 1 from public.accounts where accounts.id=(p_data->>'account_id')::uuid and user_id=uid and kind in('cash','bank')) then raise exception 'Cash/bank account required';end if;
   if amount>0 then tid:=public.post_transaction(p_key,case when item->>'kind'='income' then 'income' else 'expense' end,amount,case when item->>'kind'<>'income' then (p_data->>'account_id')::uuid end,case when item->>'kind'='income' then (p_data->>'account_id')::uuid end,item->>'title');end if;
  elsif p_data->>'existing_event_id' is not null then
   select ce.id into cid from public.credit_events ce where ce.id=(p_data->>'existing_event_id')::uuid and ce.user_id=uid and ce.card_id=(item->>'card_id')::uuid and ce.kind in('purchase','installment') and not ce.cancelled and ce.amount_minor=amount and not exists(select 1 from public.salary_payments sp where sp.card_event_id=ce.id and not sp.voided);
   if cid is null then raise exception 'Recorded purchase unavailable or already linked';end if;
  else
   result:=public.credit_mutate(p_key,case when item->>'method'='credit' then 'credit_installment' else 'credit_purchase' end,jsonb_build_object('card_id',item->>'card_id','title',item->>'title','amount_minor',amount,'date',coalesce(p_data->>'date',(now() at time zone 'Africa/Cairo')::date::text),'periods',(item->>'periods')::int,'first_due',p_data->>'first_due'));
   cid:=(result->>'id')::uuid;
  end if;
  insert into public.salary_payments(user_id,series_id,month,amount_minor,target_minor,snapshot,transaction_id,card_event_id,owns_card_event) values(uid,sid,m,amount,target,item,tid,cid,p_data->>'existing_event_id' is null) returning salary_payments.id into id;
  result:=jsonb_build_object('id',id);
 elsif p_action='reverse_payment' then
  select * into pay from public.salary_payments where salary_payments.id=(p_data->>'id')::uuid and user_id=uid;
  if not found or pay.voided then raise exception 'Payment unavailable';end if;
  if pay.card_event_id is not null and not pay.owns_card_event then update public.salary_payments set voided=true where salary_payments.id=pay.id;
  elsif pay.card_event_id is not null then result:=public.credit_mutate(p_key,'credit_cancel',jsonb_build_object('event_id',pay.card_event_id));
  elsif pay.transaction_id is not null then tid:=public.reverse_journal(p_key,pay.transaction_id);
  else update public.salary_payments set voided=true where salary_payments.id=pay.id and not voided;if not found then raise exception 'Already reversed';end if;end if;
  result:=jsonb_build_object('id',pay.id,'transaction_id',tid);
 elsif p_action='reverse_legacy' then
  tid:=(p_data->>'transaction_id')::uuid;
  if exists(select 1 from public.credit_events where transaction_id=tid or fee_transaction_id=tid) or exists(select 1 from public.salary_payments where transaction_id=tid) then raise exception 'Use the linked operation reversal';end if;
  if not exists(select 1 from public.plan_events where transaction_id=tid and user_id=uid) and not exists(select 1 from public.obligation_payments where transaction_id=tid and user_id=uid) then raise exception 'Only linked legacy payments may be reversed';end if;
  result:=jsonb_build_object('transaction_id',public.reverse_journal(p_key,tid));
 elsif p_action in('wish_create','wish_edit','wish_approve','wish_unapprove') then
  if p_action<>'wish_create' then select * into w from public.salary_wishlist where salary_wishlist.id=(p_data->>'id')::uuid and user_id=uid for update;if not found then raise exception 'Wishlist item unavailable';end if;end if;
  if p_action in('wish_create','wish_edit') then
   if w.approved_series_id is not null then raise exception 'Unapprove the unpaid plan before editing this item';end if;
   if p_data->>'method'<>'cash' and not exists(select 1 from public.credit_profiles where card_id=(p_data->>'card_id')::uuid and user_id=uid) then raise exception 'Card required';end if;
   if p_action='wish_create' then
    insert into public.salary_wishlist(user_id,title,emoji,amount_minor,method,card_id,periods) values(uid,p_data->>'title',coalesce(p_data->>'emoji','✨'),(p_data->>'amount_minor')::bigint,p_data->>'method',(p_data->>'card_id')::uuid,coalesce((p_data->>'periods')::int,1)) returning salary_wishlist.id into id;
   else update public.salary_wishlist set title=p_data->>'title',emoji=coalesce(p_data->>'emoji','✨'),amount_minor=(p_data->>'amount_minor')::bigint,method=p_data->>'method',card_id=(p_data->>'card_id')::uuid,periods=coalesce((p_data->>'periods')::int,1) where salary_wishlist.id=w.id;id:=w.id;end if;
  elsif p_action='wish_approve' then
   if w.approved_series_id is not null then return jsonb_build_object('series_id',w.approved_series_id);end if;
   m:=(p_data->>'month')::date;if m is null or extract(day from m)<>1 then raise exception 'Month required';end if;sid:=gen_random_uuid();
   if coalesce(p_data->>'method',w.method)<>'cash' and not exists(select 1 from public.credit_profiles where card_id=coalesce((p_data->>'card_id')::uuid,w.card_id) and user_id=uid) then raise exception 'Configured card required';end if;
   insert into public.salary_rules(user_id,series_id,effective_from,effective_to,title,kind,amount_minor,essential,emoji,method,card_id,periods,due_day) values(uid,sid,m,m,w.title,'optional',coalesce((p_data->>'amount_minor')::bigint,w.amount_minor),false,w.emoji,coalesce(p_data->>'method',w.method),coalesce((p_data->>'card_id')::uuid,w.card_id),coalesce((p_data->>'periods')::int,w.periods),coalesce((p_data->>'due_day')::int,1));
   update public.salary_wishlist set approved_series_id=sid,approved_month=m,amount_minor=coalesce((p_data->>'amount_minor')::bigint,w.amount_minor),method=coalesce(p_data->>'method',w.method),card_id=coalesce((p_data->>'card_id')::uuid,w.card_id),periods=coalesce((p_data->>'periods')::int,w.periods) where salary_wishlist.id=w.id;id:=w.id;
  else
   if exists(select 1 from public.salary_payments p left join public.journal_reversals j on j.original_id=p.transaction_id left join public.credit_events ce on ce.id=p.card_event_id where p.series_id=w.approved_series_id and p.user_id=uid and not p.voided and j.original_id is null and not coalesce(ce.cancelled,false)) then raise exception 'Reverse the payment before unapproving';end if;
   update public.salary_rules set archived=true where series_id=w.approved_series_id and user_id=uid;
   update public.salary_wishlist set approved_series_id=null,approved_month=null where salary_wishlist.id=w.id;id:=w.id;
  end if;result:=jsonb_build_object('id',id,'series_id',sid);
 else raise exception 'Unknown planner action';end if;
 insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,req,result);return result;
end$$;
revoke all on function public.salary_command(uuid,text,jsonb) from public,anon;
grant execute on function public.salary_command(uuid,text,jsonb) to authenticated;

create function public.salary_snapshot(p_month date,p_scenario jsonb default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();today date:=(now() at time zone 'Africa/Cairo')::date;items jsonb;item jsonb;allrows jsonb:='[]';rows jsonb:='[]';row jsonb;profiles jsonb;payments jsonb;notifications jsonb:='[]';overdue jsonb:='[]';effects jsonb:='[]';income numeric:=0;estimated numeric:=0;essential numeric:=0;optional numeric:=0;cards numeric:=0;outstanding numeric:=0;overdue_total numeric:=0;buffer numeric;legacy_due numeric:=0;legacy_receive numeric:=0;earliest date;m date;d date;first_due date;part bigint;amount bigint;periods int;i int;pool numeric;take numeric;gross numeric;remain numeric;cash_sim numeric:=0;profile public.credit_profiles%rowtype;w public.salary_wishlist%rowtype;sim jsonb;scenario_month date;unconfigured numeric;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 items:=public.salary_occurrences(p_month);
 for item in select * from jsonb_array_elements(items) loop
  if item->>'kind'='income' then estimated:=estimated+(item->>'amount_minor')::numeric;income:=income+(item->>'effective_income_minor')::numeric;
  elsif item->>'method'='cash' then
   if (item->>'essential')::boolean and item->>'kind'<>'optional' then essential:=essential+(item->>'effective_cash_minor')::numeric;else optional:=optional+(item->>'effective_cash_minor')::numeric;end if;
  end if;
 end loop;
 select coalesce(sum(s.amount_minor) filter(where direction='pay'),0),coalesce(sum(s.amount_minor) filter(where direction='receive'),0) into legacy_due,legacy_receive from public.schedule_balances s where s.user_id=uid and not exists(select 1 from public.credit_events ce where ce.user_id=uid and ce.legacy_obligation_id=s.obligation_id and not ce.cancelled) and date_trunc('month',s.due_date)::date=p_month;
 essential:=essential+legacy_due;income:=income+legacy_receive;estimated:=estimated+legacy_receive;
 select coalesce(buffer_minor,0) into buffer from public.salary_preferences where user_id=uid;buffer:=coalesce(buffer,0);
 select coalesce(sum(greatest(-b.balance_minor::numeric,0)),0) into unconfigured from public.account_balances b where b.user_id=uid and b.kind='credit_card' and not exists(select 1 from public.credit_profiles cp where cp.card_id=b.id);
 -- Actual due schedules + opening debt. Paid amounts remain commitments in their original month.
 for profile in select * from public.credit_profiles where user_id=uid loop
  for row in select jsonb_build_object('card_id',profile.card_id,'title',s.title,'due_date',s.due_date,'gross_minor',s.gross_minor,'remaining_minor',s.remaining_minor,'source','posted','id',s.id,'event_id',s.event_id) from public.credit_due_state s where s.user_id=uid and s.card_id=profile.card_id and not s.cancelled loop allrows:=allrows||jsonb_build_array(row);end loop;
  select unallocated_remaining_minor::bigint into amount from public.credit_profile_state where card_id=profile.card_id;
  if amount>0 then allrows:=allrows||jsonb_build_array(jsonb_build_object('card_id',profile.card_id,'title','دين افتتاحي غير موزع','due_date',profile.opening_due,'gross_minor',amount::text,'remaining_minor',amount::text,'source','opening'));end if;
  for row in select jsonb_build_object('card_id',profile.card_id,'title','سداد دين افتتاحي','due_date',coalesce(a.due_month,profile.opening_due),'gross_minor',sum(a.amount_minor)::text,'remaining_minor','0','source','opening_paid') from public.credit_applications a join public.credit_events e on e.id=a.event_id where e.user_id=uid and e.card_id=profile.card_id and not e.cancelled and a.due_id is null and a.kind='payment' group by a.due_month loop allrows:=allrows||jsonb_build_array(row);end loop;
 end loop;
 -- Future planning is projected, never materialized with a New Month action.
 select min(effective_from) into earliest from public.salary_rules where user_id=uid;
 if earliest is not null then
  for m in select generate_series(greatest(earliest,(p_month-interval '123 months')::date),p_month,'1 month')::date loop
   for item in select * from jsonb_array_elements(public.salary_occurrences(m)) loop
    if item->>'kind'='income' or item->>'method'='cash' or (item->>'remaining_minor')::numeric<=0 then continue;end if;
    select * into profile from public.credit_profiles where card_id=(item->>'card_id')::uuid and user_id=uid;if not found then continue;end if;
    first_due:=public.billing_date((item->>'due_date')::date,profile.statement_day,profile.due_day,profile.due_offset);
    periods:=case when item->>'method'='credit' then (item->>'periods')::int else 1 end;amount:=(item->>'remaining_minor')::bigint;
    for i in 1..periods loop
     d:=(date_trunc('month',first_due)+make_interval(months=>i-1))::date;d:=d+least(extract(day from first_due)::int,extract(day from d+interval '1 month - 1 day')::int)-1;
     part:=case when i=periods then amount-(amount/periods)*(periods-1) else amount/periods end;
     if part>0 then allrows:=allrows||jsonb_build_array(jsonb_build_object('card_id',profile.card_id,'title',item->>'title','due_date',d,'gross_minor',part::text,'remaining_minor',part::text,'source','planned','plan_month',m,'series_id',item->>'series_id'));end if;
    end loop;
   end loop;
  end loop;
 end if;
 if p_scenario is not null then
  select * into w from public.salary_wishlist where id=(p_scenario->>'wishlist_id')::uuid and user_id=uid;
  if not found or w.approved_series_id is not null then raise exception 'Choose an unapproved wishlist item';end if;
  scenario_month:=coalesce((p_scenario->>'month')::date,p_month);amount:=coalesce((p_scenario->>'amount_minor')::bigint,w.amount_minor);periods:=coalesce((p_scenario->>'periods')::int,w.periods);
  if amount not between 1 and 1000000000000 or periods not between 1 and 120 or amount<periods or extract(day from scenario_month)<>1 then raise exception 'Invalid scenario';end if;
  if coalesce(p_scenario->>'method',w.method)='cash' then
   if scenario_month=p_month then cash_sim:=amount;end if;
   effects:=jsonb_build_array(jsonb_build_object('month',scenario_month,'amount_minor',amount::text));
  else
   select * into profile from public.credit_profiles where card_id=coalesce((p_scenario->>'card_id')::uuid,w.card_id) and user_id=uid;if not found then raise exception 'Card configuration required';end if;
   first_due:=coalesce((p_scenario->>'first_due')::date,public.billing_date(scenario_month,profile.statement_day,profile.due_day,profile.due_offset));
   if coalesce(p_scenario->>'method',w.method)='visa' then periods:=1;end if;
   for i in 1..periods loop
    d:=(date_trunc('month',first_due)+make_interval(months=>i-1))::date;d:=d+least(extract(day from first_due)::int,extract(day from d+interval '1 month - 1 day')::int)-1;part:=case when i=periods then amount-(amount/periods)*(periods-1) else amount/periods end;
    allrows:=allrows||jsonb_build_array(jsonb_build_object('card_id',profile.card_id,'title',w.title,'due_date',d,'gross_minor',part::text,'remaining_minor',part::text,'source','scenario'));
    effects:=effects||jsonb_build_array(jsonb_build_object('month',date_trunc('month',d)::date,'amount_minor',part::text));
   end loop;
  end if;
 end if;
 -- Issuer refunds/credits offset future unpaid card dues, not cash or salary income.
 for profile in select * from public.credit_profiles where user_id=uid loop
  select greatest(coalesce((select sum(remaining_minor::numeric) from public.credit_due_state where card_id=profile.card_id and not cancelled),0)+(select unallocated_remaining_minor::numeric from public.credit_profile_state where card_id=profile.card_id)+(select balance_minor::numeric from public.account_balances where id=profile.card_id),0) into pool;
  for row in select value from jsonb_array_elements(allrows) where value->>'card_id'=profile.card_id::text order by (value->>'due_date')::date,value->>'source',value->>'id' loop
   gross:=(row->>'gross_minor')::numeric;remain:=(row->>'remaining_minor')::numeric;take:=least(pool,remain);pool:=pool-take;gross:=gross-take;remain:=remain-take;
   row:=row||jsonb_build_object('gross_minor',gross::text,'remaining_minor',remain::text,'issuer_credit_minor',take::text);
   if date_trunc('month',(row->>'due_date')::date)::date=p_month then cards:=cards+gross;outstanding:=outstanding+remain;rows:=rows||jsonb_build_array(row);end if;
   if (row->>'due_date')::date<today and remain>0 then overdue:=overdue||jsonb_build_array(row||jsonb_build_object('type','credit'));overdue_total:=overdue_total+remain;end if;
   if (row->>'due_date')::date between today and today+7 and remain>0 then notifications:=notifications||jsonb_build_array(row||jsonb_build_object('type','credit'));end if;
  end loop;
 end loop;
 if earliest is not null then
  for m in select generate_series(earliest,date_trunc('month',today),'1 month')::date loop
   for item in select * from jsonb_array_elements(public.salary_occurrences(m)) loop
    if item->>'kind'='income' or item->>'method'<>'cash' or (item->>'remaining_minor')::numeric<=0 then continue;end if;
    if (item->>'due_date')::date<today then overdue:=overdue||jsonb_build_array(item||jsonb_build_object('type','budget'));overdue_total:=overdue_total+(item->>'remaining_minor')::numeric;
    elsif (item->>'due_date')::date<=today+7 then notifications:=notifications||jsonb_build_array(item||jsonb_build_object('type','budget'));end if;
   end loop;
  end loop;
 end if;
 for row in select to_jsonb(s) from public.schedule_balances s where s.user_id=uid and not exists(select 1 from public.credit_events ce where ce.user_id=uid and ce.legacy_obligation_id=s.obligation_id and not ce.cancelled) and direction='pay' and remaining_minor::numeric>0 and due_date<=today+7 loop
  if (row->>'due_date')::date<today then overdue:=overdue||jsonb_build_array(row||jsonb_build_object('type','legacy_schedule'));overdue_total:=overdue_total+(row->>'remaining_minor')::numeric;else notifications:=notifications||jsonb_build_array(row||jsonb_build_object('type','legacy_schedule'));end if;
 end loop;
 select coalesce(jsonb_agg(to_jsonb(s)),'[]') into profiles from public.credit_profile_state s where s.user_id=uid;
 select coalesce(jsonb_agg(x),'[]') into payments from (
  select to_jsonb(p)||jsonb_build_object('reversed',j.original_id is not null or p.voided or coalesce(c.cancelled,false),'title',p.snapshot->>'title','source','salary') x from public.salary_payments p left join public.journal_reversals j on j.original_id=p.transaction_id left join public.credit_events c on c.id=p.card_event_id where p.user_id=uid and p.month=p_month
  union all select jsonb_build_object('id',e.id,'title',p.title,'amount_minor',e.amount_minor::text,'transaction_id',e.transaction_id,'reversed',j.original_id is not null,'source','legacy') from public.plan_events e join public.plan_items p on p.id=e.item_id left join public.journal_reversals j on j.original_id=e.transaction_id where e.user_id=uid and p.month=p_month and e.action in('spend','receive')
  union all select jsonb_build_object('id',p.id,'title',o.title,'amount_minor',p.amount_minor::text,'transaction_id',p.transaction_id,'reversed',j.original_id is not null,'source','legacy') from public.obligation_payments p join public.payment_schedules s on s.id=p.schedule_id join public.obligations o on o.id=s.obligation_id left join public.journal_reversals j on j.original_id=p.transaction_id where p.user_id=uid and date_trunc('month',s.due_date)::date=p_month
  union all select jsonb_build_object('id',e.id,'title','سداد بطاقة: '||a.name,'amount_minor',sum(ap.amount_minor)::text,'transaction_id',e.transaction_id,'reversed',e.cancelled,'source','credit')
  from public.credit_events e join public.accounts a on a.id=e.card_id join public.credit_applications ap on ap.event_id=e.id left join public.credit_dues d on d.id=ap.due_id where e.user_id=uid and e.kind='repayment' and ap.kind='payment' and date_trunc('month',coalesce(d.due_date,ap.due_month))::date=p_month group by e.id,a.name
 )x;
 return jsonb_build_object('month',p_month,'estimated_income_minor',estimated::text,'effective_income_minor',income::text,'essential_minor',essential::text,'optional_minor',(optional+cash_sim)::text,'card_commitment_minor',cards::text,'card_outstanding_minor',outstanding::text,'remaining_minor',(income-essential-optional-cash_sim-cards)::text,'safe_minor',case when unconfigured>0 then null else (income-essential-optional-cash_sim-cards-buffer)::text end,'buffer_minor',buffer::text,'unconfigured_card_minor',unconfigured::text,'overdue_minor',overdue_total::text,'items',items,'credit_dues',rows,'profiles',profiles,'payments',payments,'overdue',overdue,'notifications',notifications,'scenario_effects',effects,'unlinked_credit_events',coalesce((select jsonb_agg(to_jsonb(ce)) from (select e.* from public.credit_events e where e.user_id=uid and e.kind in('purchase','installment') and not e.cancelled and not exists(select 1 from public.salary_payments sp where sp.card_event_id=e.id and not sp.voided) order by e.created_at desc limit 100) ce),'[]'::jsonb),'existing_installments',coalesce((select jsonb_agg(to_jsonb(o)) from public.obligation_balances o where o.user_id=uid and o.kind='installment' and o.outstanding_minor::numeric>0),'[]'::jsonb),'legacy_schedules',coalesce((select jsonb_agg(to_jsonb(s)) from public.schedule_balances s where s.user_id=uid and not exists(select 1 from public.credit_events ce where ce.user_id=uid and ce.legacy_obligation_id=s.obligation_id and not ce.cancelled) and date_trunc('month',s.due_date)::date=p_month),'[]'::jsonb));
end$$;
revoke all on function public.salary_snapshot(date,jsonb) from public,anon;
grant execute on function public.salary_snapshot(date,jsonb) to authenticated;

-- Upgrade the existing backup API with the new synced data; no Auth data is replaced.
create or replace function public.export_finance() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();name text;records jsonb;tables jsonb:='{}';
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 foreach name in array array['accounts','transactions','ledger_entries','plan_items','plan_events','obligations','payment_schedules','obligation_payments','card_statements','operation_requests','import_batches','salary_rules','salary_overrides','salary_preferences','credit_profiles','credit_events','credit_dues','credit_applications','salary_payments','journal_reversals','salary_wishlist'] loop
  execute format('select coalesce(jsonb_agg(to_jsonb(r)),''[]''::jsonb) from public.%I r where user_id=$1',name) into records using uid;
  tables:=tables||jsonb_build_object(name,records);
 end loop;
 return jsonb_build_object('schema_version',6,'user_id',uid,'generated_at',now(),'tables',tables);
end$$;
revoke all on function public.export_finance() from public,anon;
grant execute on function public.export_finance() to authenticated;

create or replace function public.data_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();req jsonb;old public.operation_requests%rowtype;result jsonb;batch public.import_batches%rowtype;id uuid;r jsonb;name text;backup jsonb;records jsonb;bad bigint;conflicts bigint;added bigint:=0;skipped bigint:=0;existing public.plan_items%rowtype;key text;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_key is null or p_data is null then raise exception 'Invalid request';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 req:=case when p_action='restore' then jsonb_build_array('data','restore',p_data->>'sha256') else jsonb_build_array('data',p_action,p_data) end;
 select * into old from public.operation_requests where user_id=uid and operation_requests.key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 if p_action='stage_import' then
  if p_data->>'currency' is distinct from 'EGP' or jsonb_typeof(p_data->'rows') is distinct from 'array' or jsonb_array_length(p_data->'rows') not between 1 and 500 then raise exception 'Invalid reviewed import';end if;
  if (select count(distinct (x->>'source_id',x->>'month'))<>count(*) from jsonb_array_elements(p_data->'rows')x) then raise exception 'Duplicate source rows';end if;
  for r in select * from jsonb_array_elements(p_data->'rows') loop
   if r->>'reviewed' is distinct from 'true' or length(trim(coalesce(r->>'title',''))) not between 1 and 120 or length(coalesce(r->>'source_id','')) not between 1 and 200
    or (r->>'amount_minor') is null or (r->>'amount_minor')::bigint not between 1 and 1000000000000
    or r->>'kind' is null or r->>'mode' is null or r->>'priority' is null or (r->>'kind') not in('requirement','purchase','income') or (r->>'mode') not in('direct','tracked','funded')
    or (r->>'month')::date is null or extract(day from (r->>'month')::date)<>1 or (r->>'due_date')::date is null
    or (r->>'priority')::int not between 1 and 3 or r->>'kind'='income' and r->>'mode'<>'direct' then raise exception 'Invalid import row';end if;
  end loop;
  insert into public.import_batches(user_id,source_url,rows) values(uid,p_data->>'source_url',p_data->'rows') returning import_batches.id into id;result:=jsonb_build_object('id',id);
 elsif p_action='apply_import' then
  select * into batch from public.import_batches where import_batches.id=(p_data->>'id')::uuid and user_id=uid for update;
  if not found then raise exception 'Import unavailable';end if;
  if batch.state='applied' then result:=jsonb_build_object('id',batch.id,'already_applied',true);
  else
   for r in select * from jsonb_array_elements(batch.rows) loop
    key:='notion:'||(r->>'source_id')||':'||(r->>'month');
    select * into existing from public.plan_items where user_id=uid and source_key=key;
    if found then
     if existing.title<>trim(r->>'title') or existing.amount_minor<>(r->>'amount_minor')::bigint or existing.mode<>r->>'mode' or existing.kind<>r->>'kind' or existing.due_date<>(r->>'due_date')::date or existing.priority<>(r->>'priority')::int or existing.recurring<>coalesce((r->>'recurring')::boolean,false) then raise exception 'Source already imported with a different mapping; review conflict';end if;
     skipped:=skipped+1;
    else
     perform public.plan_command(gen_random_uuid(),'create',r||jsonb_build_object('source_key',key));added:=added+1;
    end if;
   end loop;
   update public.import_batches set state='applied',applied_at=now() where import_batches.id=batch.id;result:=jsonb_build_object('id',batch.id,'added',added,'skipped',skipped);
  end if;
 elsif p_action='restore' then
  if p_data->>'payload_text' is null or octet_length(p_data->>'payload_text')>20000000 or encode(sha256(convert_to(p_data->>'payload_text','UTF8')),'hex') is distinct from p_data->>'sha256' then raise exception 'Invalid backup checksum or size';end if;
  backup:=(p_data->>'payload_text')::jsonb;
  perform set_config('my_money.restore','true',true);
  if (backup->>'schema_version' is null or backup->>'schema_version' not in('5','6')) or backup->>'user_id' is distinct from uid::text then raise exception 'Backup version or owner mismatch';end if;
  foreach name in array array['accounts','transactions','ledger_entries','plan_items','plan_events','obligations','payment_schedules','obligation_payments','card_statements','operation_requests','import_batches','salary_rules','salary_overrides','salary_preferences','credit_profiles','credit_events','credit_dues','credit_applications','salary_payments','journal_reversals','salary_wishlist'] loop
   records:=backup->'tables'->name;
   if records is null and backup->>'schema_version'='5' and name=any(array['salary_rules','salary_overrides','salary_preferences','credit_profiles','credit_events','credit_dues','credit_applications','salary_payments','journal_reversals','salary_wishlist']) then records:='[]';end if;
   if jsonb_typeof(records) is distinct from 'array' then raise exception 'Missing backup table';end if;
   execute format('select count(*) from jsonb_populate_recordset(null::public.%I,$1) r where user_id is distinct from $2',name) into bad using records,uid;
   if bad<>0 then raise exception 'Backup ownership mismatch';end if;
   execute format('select count(*) from public.%I e join jsonb_populate_recordset(null::public.%I,$1) r on %s where to_jsonb(e)<>to_jsonb(r)',name,name,case when name='operation_requests' then 'e.key=r.key and e.user_id=r.user_id' when name='salary_preferences' then 'e.user_id=r.user_id' when name='credit_profiles' then 'e.card_id=r.card_id' when name='salary_overrides' then 'e.user_id=r.user_id and e.series_id=r.series_id and e.month=r.month' when name='journal_reversals' then 'e.original_id=r.original_id' else 'e.id=r.id' end) into conflicts using records;
   if conflicts<>0 then raise exception 'Restore conflicts with existing records; nothing overwritten';end if;
   execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I,$1) on conflict do nothing',name,name) using records;
  end loop;
  if backup->>'schema_version'='5' then perform public.sync_salary_legacy(uid);end if;
  perform set_config('my_money.restore','false',true);
  -- Validate whole restored snapshot and prevent partial/unbalanced historical journals.
  if exists(select 1 from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id where t.user_id=uid group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0) then raise exception 'Invalid backup journals';end if;
  if exists(select 1 from public.schedule_balances where user_id=uid and remaining_minor::numeric<0) or exists(select 1 from public.plan_balances where user_id=uid and paid_minor::numeric>amount_minor) then raise exception 'Backup overpayment';end if;
  perform public.assert_financial_integrity(uid);
  if exists(select d.id from public.credit_dues d join public.credit_applications a on a.due_id=d.id join public.credit_events e on e.id=a.event_id where d.user_id=uid and not e.cancelled group by d.id having sum(a.amount_minor)>d.amount_minor) then raise exception 'Invalid restored card applications';end if;
  result:=jsonb_build_object('restored',true);
 else raise exception 'Unknown data action';end if;
 insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,req,result);return result;
end$$;
revoke all on function public.data_command(uuid,text,jsonb) from public,anon;
grant execute on function public.data_command(uuid,text,jsonb) to authenticated;


-- A linked legacy installment is serviced by the card schedule, never twice through both APIs.
alter function public.obligation_command(uuid,text,jsonb) rename to obligation_command_legacy;
revoke all on function public.obligation_command_legacy(uuid,text,jsonb) from public,anon,authenticated;
create function public.obligation_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 if exists(select 1 from public.operation_requests where user_id=auth.uid() and key=p_key) then return public.obligation_command_legacy(p_key,p_action,p_data);end if;
 if p_action='settle' and exists(select 1 from public.payment_schedules s join public.credit_events e on e.legacy_obligation_id=s.obligation_id where s.id=(p_data->>'schedule_id')::uuid and e.user_id=auth.uid() and not e.cancelled) then raise exception 'This installment is serviced through its credit card';end if;
 return public.obligation_command_legacy(p_key,p_action,p_data);
end$$;
revoke all on function public.obligation_command(uuid,text,jsonb) from public,anon;
grant execute on function public.obligation_command(uuid,text,jsonb) to authenticated;

-- The old client can still create/fund/read plans, but cannot pay the same item twice.
alter function public.plan_command(uuid,text,jsonb) rename to plan_command_legacy;
revoke all on function public.plan_command_legacy(uuid,text,jsonb) from public,anon,authenticated;
create function public.plan_command(p_key uuid,p_action text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 if exists(select 1 from public.operation_requests where user_id=auth.uid() and key=p_key) then return public.plan_command_legacy(p_key,p_action,p_data);end if;
 if p_action in('spend','receive') and exists(
  select 1 from public.salary_rules r join public.salary_payments p on p.series_id=r.series_id and p.month=r.effective_from
  left join public.journal_reversals j on j.original_id=p.transaction_id left join public.credit_events ce on ce.id=p.card_event_id
  where r.legacy_plan_id=(p_data->>'id')::uuid and p.user_id=auth.uid() and not p.voided and j.original_id is null and not coalesce(ce.cancelled,false)
 ) then raise exception 'This item is serviced through the salary budget';end if;
 return public.plan_command_legacy(p_key,p_action,p_data);
end$$;
revoke all on function public.plan_command(uuid,text,jsonb) from public,anon;
grant execute on function public.plan_command(uuid,text,jsonb) to authenticated;

-- Existing import/API integrations continue to feed the salary planner without parallel financial copies.
create function public.sync_salary_legacy(p_uid uuid) returns void language plpgsql set search_path='' as $$
begin
 with recursive roots as(select id,id root from public.plan_items where user_id=p_uid and parent_id is null union all select p.id,r.root from public.plan_items p join roots r on p.parent_id=r.id where p.user_id=p_uid)
 insert into public.salary_rules(id,user_id,series_id,effective_from,effective_to,title,kind,amount_minor,base_minor,recurring,essential,due_day,legacy_plan_id)
 select p.id,p.user_id,r.root,p.month,case when not p.recurring or p.closed then p.month else (select min(c.month)-interval '1 month' from public.plan_items c where c.parent_id=p.id)::date end,p.title,case when p.kind='income' then 'income' when p.priority=3 or p.kind='purchase' then 'optional' else 'obligation' end,p.amount_minor,p.base_minor,p.recurring,p.priority<=2,extract(day from p.due_date)::int,p.id
 from public.plan_items p join roots r on r.id=p.id where not exists(select 1 from public.salary_rules sr where sr.legacy_plan_id=p.id) on conflict do nothing;
end$$;
revoke all on function public.sync_salary_legacy(uuid) from public,anon,authenticated;
create function public.plan_into_salary() returns trigger language plpgsql set search_path='' as $$
begin
 if current_setting('my_money.restore',true)='true' then return new;end if;
 perform public.sync_salary_legacy(new.user_id);
 if new.parent_id is not null then update public.salary_rules set effective_to=(new.month-interval '1 month')::date where legacy_plan_id=new.parent_id and effective_from<new.month and (effective_to is null or effective_to>=new.month);end if;
 return new;
end$$;
revoke all on function public.plan_into_salary() from public,anon,authenticated;
create trigger salary_legacy_insert after insert on public.plan_items for each row execute function public.plan_into_salary();

-- Ensure API metadata refreshes when this migration commits.
notify pgrst, 'reload schema';

-- END ORIGINAL MIGRATION.
DO $migration_complete$
declare found_objects integer; item record;
begin

 with objects(present) as (
  select to_regclass('public.'||n) is not null from unnest(array['salary_rules','salary_overrides','salary_preferences','credit_profiles','credit_events','credit_dues','credit_applications','salary_payments','journal_reversals','salary_wishlist','credit_due_state','credit_profile_state']) n
  union all select to_regprocedure('public.'||n) is not null from unnest(array['billing_date(date,integer,integer,integer)','reverse_journal(uuid,uuid)','salary_occurrences(date)','make_credit_schedule(uuid,bigint,integer,date,integer)','credit_mutate(uuid,text,jsonb)','salary_command(uuid,text,jsonb)','salary_snapshot(date,jsonb)','sync_salary_legacy(uuid)','plan_into_salary()','plan_command_legacy(uuid,text,jsonb)','obligation_command_legacy(uuid,text,jsonb)']) n
  union all select exists(select 1 from pg_trigger where tgrelid=to_regclass('public.plan_items') and tgname='salary_legacy_insert' and not tgisinternal)
 ) select count(*) filter(where present) into found_objects from objects;
 if found_objects<>24 then raise exception 'Incomplete migration: expected 24 objects, found %. Transaction rolled back.',found_objects;end if;
 for item in select * from (-- Read-only after migration 006. No amounts, account IDs or private records are returned.
with names(name) as(values('salary_rules'),('salary_overrides'),('salary_preferences'),('credit_profiles'),('credit_events'),('credit_dues'),('credit_applications'),('salary_payments'),('journal_reversals'),('salary_wishlist'))
select 'owner_rls_'||name as check_name,coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.'||name)),false) and has_table_privilege('authenticated','public.'||name,'SELECT') and not has_table_privilege('anon','public.'||name,'SELECT') as passed from names
union all
select 'no_direct_writes',not exists(select 1 from (values('salary_rules'),('salary_overrides'),('salary_preferences'),('credit_profiles'),('credit_events'),('credit_dues'),('credit_applications'),('salary_payments'),('journal_reversals'),('salary_wishlist'))t(name) cross join(values('anon'),('authenticated'))r(role_name) cross join(values('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'))p(privilege) where has_table_privilege(r.role_name,'public.'||t.name,p.privilege))
union all
select 'internal_helpers_private',not has_function_privilege('authenticated','public.credit_mutate(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('anon','public.credit_mutate(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.reverse_journal(uuid,uuid)','EXECUTE') and not has_function_privilege('authenticated','public.sync_salary_legacy(uuid)','EXECUTE') and not has_function_privilege('authenticated','public.plan_command_legacy(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.obligation_command_legacy(uuid,text,jsonb)','EXECUTE')
union all
select 'api_authorization',has_function_privilege('authenticated','public.salary_snapshot(date,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_snapshot(date,jsonb)','EXECUTE') and has_function_privilege('authenticated','public.salary_command(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_command(uuid,text,jsonb)','EXECUTE')
union all
select 'journals_still_balance',not exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0)
union all
select 'paid_card_allocations_bounded',not exists(select d.id from public.credit_dues d join public.credit_applications a on a.due_id=d.id join public.credit_events e on e.id=a.event_id where not e.cancelled group by d.id having sum(a.amount_minor)>d.amount_minor)
union all
select 'opening_allocations_bounded',not exists(select 1 from public.credit_profiles p where coalesce((select sum(e.amount_minor) from public.credit_events e where e.card_id=p.card_id and e.kind='opening' and not e.cancelled),0)+coalesce((select sum(a.amount_minor) from public.credit_applications a join public.credit_events e on e.id=a.event_id where e.card_id=p.card_id and not e.cancelled and a.due_id is null and a.kind='payment'),0)>p.opening_minor)
order by check_name) c loop
  if item.passed is distinct from true then raise exception 'Readiness failed: %. Transaction rolled back.',item.check_name;end if;
 end loop;
 if not exists(select 1 from pg_temp.my_money_006_auth_guard g where
  g.users_hash=(select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u)
  and g.owners_hash=(select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.user_id)::text,'[]')) from public.authorized_users o)
 ) then raise exception 'Authentication or owner changed; transaction rolled back';end if;
end $migration_complete$;
COMMIT;

-- This result, rather than "Success. No rows returned", confirms the entire file ran.
SELECT 'MIGRATION_006_COMMITTED' AS result,
       to_regclass('public.credit_dues') IS NOT NULL AS credit_dues_exists,
       to_regprocedure('public.salary_snapshot(date,jsonb)') IS NOT NULL AS forecast_api_exists;
