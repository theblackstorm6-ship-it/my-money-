#!/usr/bin/env bash
# Disposable PostgreSQL only. Never uses a hosted database URL.
set -euo pipefail
name="money-purchase-repayments-$$"
trap 'docker rm -fv "$name" >/dev/null 2>&1 || true' EXIT
docker run --tmpfs /var/lib/postgresql/data:rw --name "$name" -e POSTGRES_PASSWORD=test-only -d postgres:17 >/dev/null
for attempt in {1..40};do if docker exec "$name" pg_isready -U postgres >/dev/null 2>&1;then break;fi;sleep 1;done
sql(){ docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1; }
sql < tests/integration/bootstrap.sql
for file in supabase/migrations/*.sql;do
 if [[ "$file" == *"0014_purchase_repayments.sql" ]];then
  sql < supabase/tests/repayment-upgrade-before.sql
  preflight=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F '|' < supabase/checks/purchase-repayments-preflight.sql)
  printf '%s\n' "$preflight"
  if [[ "$preflight" == *"|f"* ]];then exit 1;fi
 fi
 if [[ "$file" == *"0015_home_funding_summary.sql" ]];then
  home_preflight=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F '|' < supabase/checks/home-funding-preflight.sql)
  printf '%s\n' "$home_preflight"
  if [[ "$home_preflight" == *"|f"* ]];then exit 1;fi
 fi
 sql < "$file"
done
guard_log=$(mktemp)
if sql < supabase/migrations/202612050014_purchase_repayments.sql > "$guard_log" 2>&1;then rm -f "$guard_log";echo 'FAIL: repeated 014 accepted';exit 1;fi
if ! grep -q 'Migration 014 already installed' "$guard_log";then cat "$guard_log";rm -f "$guard_log";exit 1;fi
rm -f "$guard_log"
echo 'PASS: repeat 014 is refused without partial schema changes'
sql < supabase/tests/repayment-upgrade-after.sql
sql < supabase/tests/purchase-repayments.sql
sql < supabase/tests/home-funding-and-cancellation.sql
home_checks=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F '|' < supabase/checks/home-funding-readiness.sql)
printf '%s\n' "$home_checks"
if [[ "$home_checks" == *"|f"* ]];then exit 1;fi
checks=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F '|' < supabase/checks/purchase-repayments-readiness.sql)
printf '%s\n' "$checks"
if [[ "$checks" == *"|f"* ]];then exit 1;fi
income_checks=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F '|' < supabase/checks/partial-income-readiness.sql)
printf '%s\n' "$income_checks"
if [[ "$income_checks" == *"|f"* ]];then exit 1;fi
