-- Replace this placeholder with the UUID from Authentication > Users, then run as postgres.
-- UUIDs are identifiers, not login credentials. This refuses to add a second owner.
begin;
do $$
declare owner_id uuid := 'REPLACE_WITH_AUTH_USER_UUID';
begin
 lock table public.authorized_users in exclusive mode;
 if not exists(select 1 from auth.users where id=owner_id and email_confirmed_at is not null) then
  raise exception 'Create and confirm the Auth user first';
 end if;
 if exists(select 1 from public.authorized_users where user_id<>owner_id) then
  raise exception 'A different owner is already authorized; no changes made';
 end if;
 insert into public.authorized_users(user_id) values(owner_id) on conflict do nothing;
end $$;
commit;
