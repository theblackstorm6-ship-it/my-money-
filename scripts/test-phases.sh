#!/usr/bin/env bash
set -euo pipefail
phase=${1:-5}
name="my-money-phases-$$"
trap 'docker rm -fv "$name" >/dev/null 2>&1 || true' EXIT
docker run --tmpfs /var/lib/postgresql/data:rw --name "$name" -e POSTGRES_PASSWORD=test-only-password -d postgres:17 >/dev/null
for attempt in {1..60};do if docker exec "$name" pg_isready -U postgres >/dev/null 2>&1;then break;fi;sleep 1;done
sql(){ docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1; }
sql < tests/integration/bootstrap.sql
sql < supabase/migrations/202611160001_foundation.sql
sql < supabase/tests/ledger.sql
# A committed Phase 1 sentinel proves additive upgrades preserve existing data/auth.
sql <<'SQL'
insert into auth.users(id) values('33333333-3333-4333-8333-333333333333');
insert into public.authorized_users values('33333333-3333-4333-8333-333333333333');
set role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select public.post_transaction(gen_random_uuid(),'opening',54321,null,null,'','Upgrade sentinel','cash');
reset role;
SQL
for n in $(seq 2 "$phase");do
 file=$(find supabase/migrations -name "20261116000${n}_*.sql")
 if [[ -n "$file" ]];then sql < "$file";fi
 test="supabase/tests/phase${n}.sql"
 if [[ -f "$test" ]];then sql < "$test";fi
 sql <<'SQL'
do $$begin
 if not exists(select 1 from public.account_balances where user_id='33333333-3333-4333-8333-333333333333' and balance_minor='54321') or (select count(*) from public.transactions where user_id='33333333-3333-4333-8333-333333333333')<>1 or not exists(select 1 from public.authorized_users where user_id='33333333-3333-4333-8333-333333333333') then raise exception 'Existing Phase 1 data changed during upgrade';end if;
 raise notice 'PASS: upgrade preserves existing ledger and authorized owner';
end$$;
SQL
done
if [[ "$phase" -ge 5 ]];then
 readiness=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F "|" < supabase/checks/application-readiness.sql)
 printf "%s\n" "$readiness"
 if [[ "$readiness" == *"|f"* ]];then exit 1;fi
fi
