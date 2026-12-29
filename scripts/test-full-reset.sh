#!/usr/bin/env bash
# Tests the exact one-time SQL file against disposable local PostgreSQL only.
set -euo pipefail
name="my-money-reset-$$"
log=$(mktemp)
trap 'docker rm -fv "$name" >/dev/null 2>&1 || true; rm -f "$log"' EXIT
docker run --tmpfs /var/lib/postgresql/data:rw --name "$name" -e POSTGRES_PASSWORD=test-only-password -d postgres:17 >/dev/null
for attempt in {1..60}; do if docker exec "$name" pg_isready -U postgres >/dev/null 2>&1; then break; fi; sleep 1; done
sql(){ docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 "$@"; }
assert_unchanged(){
 sql <<'SQL'
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select reset_test.assert_true((public.export_finance()->'tables')=(select payload->'tables' from reset_test.before_data where user_id=auth.uid()),'refused reset rolls back every owner financial row');
select reset_test.assert_true((select tgenabled='O' from pg_trigger where tgrelid='public.ledger_entries'::regclass and tgname='balanced_entries'),'journal trigger remains enabled after rollback');
SQL
}
sql < tests/integration/bootstrap.sql
for file in supabase/migrations/*.sql; do sql --single-transaction < "$file"; done
sql < supabase/tests/full-reset-setup.sql
sql < supabase/tests/polish-reset-setup.sql
# Never guess an owner if multiple accounts are authorized.
if sql < supabase/maintenance/reset-authorized-user-finances.sql > "$log" 2>&1; then echo 'FAIL: ambiguous ownership accepted' >&2; exit 1; fi
assert_unchanged
sql -c "delete from public.authorized_users where user_id='22222222-2222-4222-8222-222222222222';"
# A new integration table must cause a refusal, not an invented destructive scope.
sql -c 'create table public.unfamiliar_integration(user_id uuid, note text);'
if sql < supabase/maintenance/reset-authorized-user-finances.sql > "$log" 2>&1; then echo 'FAIL: unfamiliar schema accepted' >&2; exit 1; fi
assert_unchanged
sql -c 'drop table public.unfamiliar_integration;'
# A cross-user legacy FK must roll back the entire deletion, never cascade.
sql <<'SQL'
create table reset_test.cross_owner_link as select id,legacy_plan_id from public.salary_rules where user_id='11111111-1111-4111-8111-111111111111' and legacy_plan_id is not null limit 1;
update public.salary_rules set legacy_plan_id=null where id=(select id from reset_test.cross_owner_link);
insert into public.salary_rules(user_id,series_id,effective_from,effective_to,title,kind,amount_minor,base_minor,recurring,essential,method,periods,due_day,legacy_plan_id)
select '22222222-2222-4222-8222-222222222222',gen_random_uuid(),'2026-12-01','2026-12-01','Cross-owner fixture','obligation',100,100,false,true,'cash',1,1,legacy_plan_id from reset_test.cross_owner_link;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
update reset_test.before_data set payload=public.export_finance() where user_id=auth.uid();
SQL
if sql < supabase/maintenance/reset-authorized-user-finances.sql > "$log" 2>&1; then echo 'FAIL: cross-owner dependency was ignored' >&2; exit 1; fi
grep -q 'foreign key constraint' "$log"
assert_unchanged
sql <<'SQL'
delete from public.salary_rules where title='Cross-owner fixture';
update public.salary_rules set legacy_plan_id=(select legacy_plan_id from reset_test.cross_owner_link) where id=(select id from reset_test.cross_owner_link);
SQL
# The same file the owner receives must now succeed.
sql < supabase/maintenance/reset-authorized-user-finances.sql
checks=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F "|" < supabase/checks/financial-reset-readiness.sql)
printf "%s\n" "$checks"
if [[ "$checks" == *"|f|"* ]];then echo 'FAIL: reset readiness check failed' >&2;exit 1;fi
sql < supabase/tests/full-reset-verify.sql
