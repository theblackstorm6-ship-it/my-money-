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
for n in $(seq 2 "$phase");do
 file=$(find supabase/migrations -name "20261116000${n}_*.sql")
 if [[ -n "$file" ]];then sql < "$file";fi
 test="supabase/tests/phase${n}.sql"
 if [[ -f "$test" ]];then sql < "$test";fi
done
