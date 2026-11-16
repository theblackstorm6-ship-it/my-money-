-- Phase 2: additive planning tables. Existing journals and auth model are unchanged.
create table public.operation_requests (
 user_id uuid not null references auth.users(id), key uuid not null, request jsonb not null,
 result jsonb not null, created_at timestamptz not null default now(), primary key(user_id,key)
);
create table public.plan_items (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id),
 title text not null check(length(trim(title)) between 1 and 120),
 month date not null check(extract(day from month)=1), due_date date not null,
 kind text not null check(kind in ('requirement','purchase','income')),
 mode text not null check(mode in ('direct','tracked','funded')),
 amount_minor bigint not null check(amount_minor between 1 and 1000000000000),
 priority integer not null default 2 check(priority between 1 and 3), recurring boolean not null default false,
 closed boolean not null default false, base_minor bigint not null default 0 check(base_minor between 0 and 1000000000000), parent_id uuid, source_key text,
 created_at timestamptz not null default now(), unique(id,user_id), unique(user_id,source_key),
 foreign key(parent_id,user_id) references public.plan_items(id,user_id),
 check(kind<>'income' or mode='direct')
);
create unique index plan_occurrence on public.plan_items(user_id,parent_id,month) where parent_id is not null;
create table public.plan_events (
 id uuid primary key default gen_random_uuid(),user_id uuid not null,
 item_id uuid not null, action text not null check(action in ('fund','release','spend','receive')),
 amount_minor bigint not null check(amount_minor>0), transaction_id uuid unique,
 created_at timestamptz not null default now(),
 foreign key(item_id,user_id) references public.plan_items(id,user_id),
 foreign key(transaction_id,user_id) references public.transactions(id,user_id)
);
create index plan_events_item on public.plan_events(item_id);
alter table public.operation_requests enable row level security;
alter table public.plan_items enable row level security;
alter table public.plan_events enable row level security;
create policy own_requests on public.operation_requests for select to authenticated using(user_id=auth.uid() and public.is_owner());
create policy own_plans on public.plan_items for select to authenticated using(user_id=auth.uid() and public.is_owner());
create policy own_plan_events on public.plan_events for select to authenticated using(user_id=auth.uid() and public.is_owner());
revoke all on public.operation_requests,public.plan_items,public.plan_events from anon,authenticated;
grant select on public.operation_requests,public.plan_items,public.plan_events to authenticated;
create view public.plan_balances with(security_invoker=true) as
 select p.*,coalesce(sum(e.amount_minor) filter(where action in ('spend','receive')),0)::text paid_minor,
 (coalesce(sum(e.amount_minor) filter(where action='fund'),0)-coalesce(sum(e.amount_minor) filter(where action in('release','spend')),0))::text reserved_minor,
 greatest(p.amount_minor-coalesce(sum(e.amount_minor) filter(where action in('spend','receive')),0),0)::text remaining_minor
 from public.plan_items p left join public.plan_events e on e.item_id=p.id group by p.id;
revoke all on public.plan_balances from anon,authenticated;
grant select on public.plan_balances to authenticated;

create function public.plan_command(p_key uuid,p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); req jsonb; old public.operation_requests%rowtype; p public.plan_items%rowtype;
 id uuid; tid uuid; amount bigint; paid numeric; reserved numeric; cash numeric; result jsonb; target date; nextdue date; carried bigint; existing uuid;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 if p_key is null or p_data is null then raise exception 'Invalid request';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));req:=jsonb_build_array(p_action,p_data);
 select * into old from public.operation_requests where user_id=uid and key=p_key;
 if found then if old.request<>req then raise exception 'Idempotency conflict';end if;return old.result;end if;
 if p_action='create' then
  insert into public.plan_items(user_id,title,month,due_date,kind,mode,amount_minor,priority,recurring,source_key,base_minor)
  values(uid,trim(p_data->>'title'),(p_data->>'month')::date,(p_data->>'due_date')::date,p_data->>'kind',p_data->>'mode',(p_data->>'amount_minor')::bigint,coalesce((p_data->>'priority')::int,2),coalesce((p_data->>'recurring')::boolean,false),p_data->>'source_key',case when coalesce((p_data->>'recurring')::boolean,false) then (p_data->>'amount_minor')::bigint else 0 end) returning plan_items.id into id;
  result:=jsonb_build_object('id',id);
 elsif p_action in('spend','receive','fund','release','close') then
  select * into p from public.plan_items where plan_items.id=(p_data->>'id')::uuid and user_id=uid for update;
  if not found or p.closed then raise exception 'Plan unavailable';end if;
  select paid_minor::numeric,reserved_minor::numeric into paid,reserved from public.plan_balances where plan_balances.id=p.id;
  amount:=(p_data->>'amount_minor')::bigint;
  if p_action='close' then
   if p.mode='funded' and reserved>0 then raise exception 'Release remaining funds first';end if;
   update public.plan_items set closed=true where plan_items.id=p.id;
  else
   if amount is null or amount<=0 or amount>1000000000000 then raise exception 'Invalid amount';end if;
   if p_action='fund' then
    if p.mode<>'funded' or paid+reserved+amount>p.amount_minor then raise exception 'Invalid funding';end if;
    select coalesce(sum(balance_minor::numeric),0) into cash from public.account_balances where user_id=uid and kind in('cash','bank');
    if cash-(select coalesce(sum(greatest(reserved_minor::numeric,0)),0) from public.plan_balances where user_id=uid and mode='funded')<amount then raise exception 'Insufficient unreserved cash';end if;
   elsif p_action='release' then
    if p.mode<>'funded' or amount>reserved then raise exception 'Invalid release';end if;
   else
    if paid+amount>p.amount_minor then raise exception 'Payment exceeds remaining plan';end if;
    if p_action='receive' and p.kind<>'income' or p_action='spend' and p.kind='income' then raise exception 'Wrong payment direction';end if;
    if p.mode='funded' and reserved<amount then raise exception 'Insufficient envelope funds';end if;
    tid:=public.post_transaction(p_key,case when p_action='receive' then 'income' else 'expense' end,amount,
     case when p_action='spend' then (p_data->>'account_id')::uuid end,case when p_action='receive' then (p_data->>'account_id')::uuid end,p.title);
   end if;
   insert into public.plan_events(user_id,item_id,action,amount_minor,transaction_id) values(uid,p.id,p_action,amount,tid);
  end if;
  result:=jsonb_build_object('id',p.id,'transaction_id',tid);
 elsif p_action='rollover' then
  target:=(p_data->>'month')::date;
  if target is null or extract(day from target)<>1 then raise exception 'Invalid month';end if;
  for p in select * from public.plan_items where user_id=uid and month=(target-interval '1 month')::date and not closed and (recurring or mode in('tracked','funded')) order by id for update loop
   if exists(select 1 from public.plan_items where user_id=uid and parent_id=p.id and month=target) then continue;end if;
   select paid_minor::numeric,reserved_minor::numeric into paid,reserved from public.plan_balances where plan_balances.id=p.id;
   carried:=case when p.mode='funded' then greatest(reserved,0)::bigint when p.mode='tracked' then greatest(p.amount_minor-paid,0)::bigint else 0 end;
   nextdue:=target+least(extract(day from p.due_date)::int-1,extract(day from target+interval '1 month - 1 day')::int-1);
   if (case when p.recurring then p.base_minor else 0 end)+carried=0 then continue;end if;
   insert into public.plan_items(user_id,title,month,due_date,kind,mode,amount_minor,priority,recurring,parent_id,base_minor)
   values(uid,p.title,target,nextdue,p.kind,p.mode,(case when p.recurring then p.base_minor else 0 end)+carried,p.priority,p.recurring,p.id,p.base_minor) returning plan_items.id into id;
   if p.mode='funded' and carried>0 then
    insert into public.plan_events(user_id,item_id,action,amount_minor) values(uid,p.id,'release',carried),(uid,id,'fund',carried);
   end if;
   if p.mode in('tracked','funded') then update public.plan_items set closed=true where plan_items.id=p.id;end if;
  end loop;
  result:=jsonb_build_object('month',target);
 else raise exception 'Unknown plan action';end if;
 insert into public.operation_requests(user_id,key,request,result) values(uid,p_key,req,result);return result;
end $$;
revoke all on function public.plan_command(uuid,text,jsonb) from public,anon;
grant execute on function public.plan_command(uuid,text,jsonb) to authenticated;
