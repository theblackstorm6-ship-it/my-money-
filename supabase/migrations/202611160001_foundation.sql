-- All amounts are EGP minor units. Positive entry = debit, negative = credit.
create table public.authorized_users (user_id uuid primary key references auth.users(id));
alter table public.authorized_users enable row level security;
create function public.is_owner() returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.authorized_users where user_id = auth.uid())
$$;
revoke all on function public.is_owner() from public;
grant execute on function public.is_owner() to authenticated;

create table public.accounts (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id),
 name text not null check(length(trim(name)) between 1 and 80),
 kind text not null check(kind in ('cash','bank','credit_card','income','expense','equity')),
 currency text not null default 'EGP' check(currency='EGP'),
 created_at timestamptz not null default now(), unique(id,user_id)
);
create unique index system_accounts on public.accounts(user_id,kind) where kind in ('income','expense','equity');
create table public.transactions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id),
 idempotency_key uuid not null, request jsonb not null,
 kind text not null check(kind in ('opening','income','expense','transfer')),
 amount_minor bigint not null check(amount_minor between 0 and 1000000000000),
 description text not null default '' check(length(description)<=240),
 source_id uuid, destination_id uuid, created_at timestamptz not null default now(),
 unique(user_id,idempotency_key), unique(id,user_id),
 foreign key(source_id,user_id) references public.accounts(id,user_id),
 foreign key(destination_id,user_id) references public.accounts(id,user_id)
);
create table public.ledger_entries (
 id uuid primary key default gen_random_uuid(), user_id uuid not null,
 transaction_id uuid not null, account_id uuid not null, amount_minor bigint not null,
 foreign key(transaction_id,user_id) references public.transactions(id,user_id),
 foreign key(account_id,user_id) references public.accounts(id,user_id),
 unique(transaction_id,account_id)
);
create index entries_account on public.ledger_entries(account_id);
create index transactions_history on public.transactions(user_id,created_at desc);

-- Deferred constraint checks the complete journal at commit, including journals with no entries.
create function public.check_balanced() returns trigger language plpgsql set search_path = '' as $$
declare tid uuid; n bigint; total numeric;
begin
 if TG_TABLE_NAME='transactions' then tid:=new.id; else tid:=coalesce(new.transaction_id,old.transaction_id); end if;
 select count(*),coalesce(sum(amount_minor),0) into n,total from public.ledger_entries where transaction_id=tid;
 if n<2 or total<>0 then raise exception 'Unbalanced journal' using errcode='23514'; end if;
 return null;
end $$;
create constraint trigger balanced_entries after insert or update or delete on public.ledger_entries deferrable initially deferred for each row execute function public.check_balanced();
create constraint trigger balanced_transaction after insert or update on public.transactions deferrable initially deferred for each row execute function public.check_balanced();

alter table public.accounts enable row level security;
alter table public.transactions enable row level security;
alter table public.ledger_entries enable row level security;
create policy own_accounts on public.accounts for select to authenticated using(user_id=auth.uid() and public.is_owner());
create policy own_transactions on public.transactions for select to authenticated using(user_id=auth.uid() and public.is_owner());
create policy own_entries on public.ledger_entries for select to authenticated using(user_id=auth.uid() and public.is_owner());
revoke all on public.authorized_users,public.accounts,public.transactions,public.ledger_entries from anon,authenticated;
grant select on public.accounts,public.transactions,public.ledger_entries to authenticated;

create view public.account_balances with (security_invoker=true) as
 select a.id,a.user_id,a.name,a.kind,a.currency,a.created_at,
 coalesce(sum(e.amount_minor),0)::text as balance_minor
 from public.accounts a left join public.ledger_entries e on e.account_id=a.id and e.user_id=a.user_id
 where a.kind in ('cash','bank','credit_card') group by a.id;
revoke all on public.account_balances from anon,authenticated;
grant select on public.account_balances to authenticated;

-- One RPC supports account creation + opening balance and all confirmed mutations atomically.
create function public.post_transaction(p_key uuid,p_kind text,p_amount bigint,p_source uuid default null,p_destination uuid default null,p_description text default '',p_account_name text default null,p_account_kind text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid:=auth.uid(); req jsonb; previous public.transactions%rowtype; tid uuid; aid uuid; contra uuid; debit uuid; credit uuid; k text;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501'; end if;
 if p_key is null or p_kind is null or p_amount is null or p_amount<0 or p_amount>1000000000000 or p_description is null or length(p_description)>240 then raise exception 'Invalid request'; end if;
 req:=jsonb_build_array(p_kind,p_amount,p_source,p_destination,p_description,p_account_name,p_account_kind);
 -- Serialize requests from this user, including concurrent retries and system-account creation.
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select * into previous from public.transactions where user_id=uid and idempotency_key=p_key;
 if found then
  if previous.request<>req then raise exception 'Idempotency key reused with different request'; end if;
  return previous.id;
 end if;
 if p_kind='opening' then
  if p_account_kind is null or p_account_kind not in ('cash','bank','credit_card') or p_account_name is null or length(trim(p_account_name)) not between 1 and 80 or p_source is not null or p_destination is not null then raise exception 'Invalid account'; end if;
  insert into public.accounts(user_id,name,kind) values(uid,trim(p_account_name),p_account_kind) returning id into aid;
  k:='equity';
 else
  if p_kind not in ('income','expense','transfer') or p_amount=0 or p_account_name is not null or p_account_kind is not null then raise exception 'Invalid transaction'; end if;
  if p_kind='income' then
   if p_source is not null or p_destination is null then raise exception 'Invalid income'; end if;
   aid:=p_destination; k:='income';
  elsif p_kind='expense' then
   if p_source is null or p_destination is not null then raise exception 'Invalid expense'; end if;
   aid:=p_source; k:='expense';
  else
   if p_source is null or p_destination is null or p_source=p_destination then raise exception 'Invalid transfer'; end if;
  end if;
  if p_kind='transfer' then
   if (select count(*) from public.accounts where user_id=uid and id in(p_source,p_destination) and kind in('cash','bank','credit_card'))<>2 then raise exception 'Invalid accounts'; end if;
  elsif not exists(select 1 from public.accounts where id=aid and user_id=uid and kind in('cash','bank','credit_card')) then raise exception 'Invalid account'; end if;
 end if;
 if k is not null then
  insert into public.accounts(user_id,name,kind) values(uid,k,k) on conflict(user_id,kind) where kind in('income','expense','equity') do nothing;
  select id into contra from public.accounts where user_id=uid and kind=k;
 end if;
 if p_kind='income' then debit:=aid;credit:=contra;
 elsif p_kind='expense' then debit:=contra;credit:=aid;
 elsif p_kind='transfer' then debit:=p_destination;credit:=p_source;
 elsif p_account_kind='credit_card' then debit:=contra;credit:=aid;
 else debit:=aid;credit:=contra; end if;
 -- Zero opening balances retain two zero-valued entries for a complete journal.
 insert into public.transactions(user_id,idempotency_key,request,kind,amount_minor,description,source_id,destination_id)
 values(uid,p_key,req,p_kind,p_amount,p_description,case when p_kind='opening' then null else p_source end,case when p_kind='opening' then aid else p_destination end) returning id into tid;
 insert into public.ledger_entries(user_id,transaction_id,account_id,amount_minor) values(uid,tid,debit,p_amount),(uid,tid,credit,-p_amount);
 return tid;
end $$;
revoke all on function public.post_transaction(uuid,text,bigint,uuid,uuid,text,text,text) from public,anon;
grant execute on function public.post_transaction(uuid,text,bigint,uuid,uuid,text,text,text) to authenticated;
