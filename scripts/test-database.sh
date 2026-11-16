#!/usr/bin/env bash
set -euo pipefail
# Disposable PostgreSQL with a minimal Supabase auth role/uid shim; never a production DB.
name="my-money-test-$$"
trap 'docker rm -fv "$name" >/dev/null 2>&1 || true' EXIT
docker run --tmpfs /var/lib/postgresql/data:rw --name "$name" -e POSTGRES_PASSWORD=test-only-password -d postgres:17 >/dev/null
for attempt in {1..60}; do
 if docker exec "$name" pg_isready -U postgres >/dev/null 2>&1; then break; fi
 sleep 1
done
sql() { docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 "$@"; }
sql < tests/integration/bootstrap.sql
before=$(sql -At -F "|" < supabase/checks/before-migration.sql)
printf "%s\n" "$before"
if [[ "|$before" == *"|f"* ]]; then echo "Migration preflight failed" >&2; exit 1; fi
sql < supabase/migrations/202611160001_foundation.sql
sql < supabase/tests/ledger.sql
# Concurrent identical requests must serialize to one journal and one account.
sql <<'SQL'
insert into auth.users values('33333333-3333-4333-8333-333333333333');
insert into public.authorized_users values('33333333-3333-4333-8333-333333333333');
SQL
request="set role authenticated; select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false); select public.post_transaction('33333333-0000-4000-8000-000000000001','opening',12345,null,null,'','Concurrent','cash');"
sql -c "$request" > /dev/null & first=$!
sql -c "$request" > /dev/null & second=$!
wait "$first"
wait "$second"
sql <<'SQL'
do $$begin
 if (select count(*) from public.transactions)<>1 or (select count(*) from public.ledger_entries)<>2 or (select count(*) from public.accounts where kind='cash')<>1 then raise exception 'Concurrent idempotency failed';end if;
 raise notice 'PASS: concurrent idempotency';
end$$;
SQL

readiness=$(sql -At -F "|" < supabase/checks/after-migration.sql)
printf "%s\n" "$readiness"
if [[ "$readiness" == *"|f"* ]]; then echo "Database readiness failed" >&2; exit 1; fi

# Exercise the hosted provisioning helper with the minimal auth shim extended for confirmation.
sql <<'SQL'
alter table auth.users add column email_confirmed_at timestamptz;
update auth.users set email_confirmed_at=now();
SQL
sed 's/REPLACE_WITH_AUTH_USER_UUID/33333333-3333-4333-8333-333333333333/' supabase/checks/provision-owner.sql | sql
sed 's/REPLACE_WITH_AUTH_USER_UUID/33333333-3333-4333-8333-333333333333/' supabase/checks/provision-owner.sql | sql
sql -c "insert into auth.users(id,email_confirmed_at) values('44444444-4444-4444-8444-444444444444',now());" > /dev/null
if sed 's/REPLACE_WITH_AUTH_USER_UUID/44444444-4444-4444-8444-444444444444/' supabase/checks/provision-owner.sql | sql; then
 echo 'FAIL: provisioning a second owner was accepted' >&2; exit 1
fi
echo 'PASS: owner provisioning is idempotent and rejects a different second owner'
reconcile=$(sql -At -F "|" < supabase/checks/trial-reconcile.sql)
printf "%s\n" "$reconcile"
if [[ "|$reconcile" == *"|f"* ]]; then echo "Reconciliation failed" >&2; exit 1; fi
