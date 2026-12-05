#!/usr/bin/env bash
# Disposable PostgreSQL only. Never accepts or connects to a hosted database URL.
set -euo pipefail
name="money-forecast-source-$$"
log=$(mktemp)
trap 'docker rm -fv "$name" >/dev/null 2>&1 || true; rm -f "$log"' EXIT
docker run --tmpfs /var/lib/postgresql/data:rw --name "$name" -e POSTGRES_PASSWORD=test-only -d postgres:17 >/dev/null
for attempt in {1..40};do if docker exec "$name" pg_isready -U postgres >/dev/null 2>&1;then break;fi;sleep 1;done
sql(){ docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1; }
sql < tests/integration/bootstrap.sql
for file in supabase/migrations/*.sql;do
 if [[ "$file" == *"0014_purchase_repayments.sql" ]];then break;fi
 sql < "$file"
done
sql < supabase/tests/repayment-upgrade-before.sql
sql < supabase/tests/forecast-line-endings-before.sql
preflight=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F '|' < supabase/checks/purchase-repayments-preflight.sql)
if [[ "$preflight" != *"approved_forecast_engine|f"* ]] || [[ $(printf '%s\n' "$preflight" | grep -c '|f$') != 1 ]];then echo 'FAIL: CRLF must fail only the exact forecast hash';exit 1;fi
echo 'PASS: observed seven TRUE / one FALSE preflight reproduced exactly'
sql < supabase/checks/repair-forecast-engine-line-endings.sql
sql < supabase/tests/forecast-line-endings-after.sql
sql < supabase/checks/repair-forecast-engine-line-endings.sql
sql <<'SQL'
DO $$DECLARE body text;definition text;BEGIN
 SELECT prosrc,pg_get_functiondef(oid) INTO body,definition FROM pg_proc WHERE oid=to_regprocedure('public.salary_snapshot_v6(date,jsonb)');
 EXECUTE replace(definition,body,body||chr(10)||'-- unreviewed fixture change');
END$$;
SQL
if sql < supabase/checks/repair-forecast-engine-line-endings.sql > "$log" 2>&1;then echo 'FAIL: unreviewed source was accepted';exit 1;fi
grep -q 'differs from the reviewed production definition' "$log"
sql <<'SQL'
SELECT line_ending_test.assert_true((SELECT position('-- unreviewed fixture change' in prosrc)>0 FROM pg_proc WHERE oid=to_regprocedure('public.salary_snapshot_v6(date,jsonb)')),'unreviewed body is refused without overwriting it');
DO $$BEGIN EXECUTE (SELECT definition FROM line_ending_test.canonical_definition);END$$;
SQL
preflight=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F '|' < supabase/checks/purchase-repayments-preflight.sql)
printf '%s\n' "$preflight"
if [[ "$preflight" == *"|f"* ]];then exit 1;fi
# Decode on the server to preserve CRLF bytes exactly, like a Windows SQL Editor paste.
# The test DO is the atomic transaction envelope, so remove only migration's outer BEGIN/COMMIT.
python - <<'PY' | sql
from pathlib import Path
import base64
source=Path('supabase/migrations/202612050014_purchase_repayments.sql').read_text()
source=source.replace('\nBEGIN;\n','\n',1)
assert source.endswith('COMMIT;\n')
source=source[:-len('COMMIT;\n')]
encoded=base64.b64encode(source.replace('\n','\r\n').encode()).decode()
print("DO $fixture$BEGIN EXECUTE convert_from(decode('"+encoded+"','base64'),'UTF8');END$fixture$;")
PY
checks=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F '|' < supabase/checks/purchase-repayments-readiness.sql)
printf '%s\n' "$checks"
if [[ "$checks" == *"|f"* ]];then exit 1;fi
echo 'PASS: Windows CRLF migration paste produces the exact LF readiness hash'
sql < supabase/tests/repayment-upgrade-after.sql
sql < supabase/tests/purchase-repayments.sql
