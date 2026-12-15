#!/usr/bin/env bash
# Disposable PostgreSQL only. Never uses a hosted database URL.
set -euo pipefail
name="money-recurring-$$"
trap 'docker rm -fv "$name" >/dev/null 2>&1 || true' EXIT
docker run --tmpfs /var/lib/postgresql/data:rw --name "$name" -e POSTGRES_PASSWORD=test-only -d postgres:17 >/dev/null
for attempt in {1..40};do if docker exec "$name" pg_isready -U postgres >/dev/null 2>&1;then break;fi;sleep 1;done
sql(){ docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1; }
sql < tests/integration/bootstrap.sql
for file in supabase/migrations/*.sql;do sql < "$file";done
sql < supabase/tests/recurring-scopes.sql
checks=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F '|' < supabase/checks/recurring-edit-readiness.sql)
printf '%s\n' "$checks"
if [[ "$checks" == *"|f"* ]];then exit 1;fi
