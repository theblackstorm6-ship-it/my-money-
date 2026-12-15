#!/usr/bin/env bash
# Disposable PostgreSQL only. No hosted database access.
set -euo pipefail
name="money-credit-$$"
trap 'docker rm -fv "$name" >/dev/null 2>&1 || true' EXIT
docker run --tmpfs /var/lib/postgresql/data:rw --name "$name" -e POSTGRES_PASSWORD=test-only -d postgres:17 >/dev/null
for attempt in {1..40};do if docker exec "$name" pg_isready -U postgres >/dev/null 2>&1;then break;fi;sleep 1;done
sql(){ docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1; }
sql < tests/integration/bootstrap.sql
for file in supabase/migrations/*.sql;do
 if [[ "$file" == *"0011_credit_workflow.sql" ]];then sql < supabase/tests/credit-upgrade-before.sql;fi
 if [[ "$file" == *"0012_salary_planner_simplification.sql" ]];then sql < supabase/tests/planner-upgrade-before.sql;fi
 if [[ "$file" == *"0013_recurring_edit_scopes.sql" ]];then sql < supabase/tests/recurring-upgrade-before.sql;fi
 sql < "$file"
 if [[ "$file" == *"0011_credit_workflow.sql" ]];then sql < supabase/tests/credit-upgrade-after.sql;fi
 if [[ "$file" == *"0012_salary_planner_simplification.sql" ]];then sql < supabase/tests/planner-upgrade-after.sql;fi
 if [[ "$file" == *"0013_recurring_edit_scopes.sql" ]];then sql < supabase/tests/recurring-upgrade-after.sql;fi
done
sql < supabase/tests/credit-workflow.sql
sql < supabase/tests/planner-methods.sql
sql < supabase/checks/credit-workflow-readiness.sql
sql < supabase/checks/planner-readiness.sql
