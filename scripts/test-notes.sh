#!/usr/bin/env bash
# Disposable local PostgreSQL only. Never connects to hosted Supabase.
set -euo pipefail
name="money-notes-$$"
guard_log=$(mktemp)
trap 'docker rm -fv "$name" >/dev/null 2>&1 || true; rm -f "$guard_log"' EXIT
docker run --tmpfs /var/lib/postgresql/data:rw --name "$name" -e POSTGRES_PASSWORD=test-only -d postgres:17 >/dev/null
for attempt in {1..40};do if docker exec "$name" pg_isready -U postgres >/dev/null 2>&1;then break;fi;sleep 1;done
sql(){ docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1; }
sql < tests/integration/bootstrap.sql
for file in supabase/migrations/*.sql;do sql < "$file";done
if sql < supabase/migrations/202611180010_universal_notes.sql > "$guard_log" 2>&1; then echo 'FAIL: repeated notes migration accepted' >&2;exit 1;fi
echo 'PASS: notes migration refuses repeat application'
sql < supabase/tests/notes.sql
sql < supabase/checks/notes-readiness.sql
