#!/usr/bin/env bash
set -euo pipefail
phase=${1:-5}
name="my-money-phases-$$"
trap 'docker rm -fv "$name" >/dev/null 2>&1 || true; rm -f "${guarded_sql:-}" "${guard_log:-}"' EXIT
docker run --tmpfs /var/lib/postgresql/data:rw --name "$name" -e POSTGRES_PASSWORD=test-only-password -d postgres:17 >/dev/null
for attempt in {1..60};do if docker exec "$name" pg_isready -U postgres >/dev/null 2>&1;then break;fi;sleep 1;done
sql(){ docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 "$@"; }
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
if [[ "${2:-}" == "salary" ]];then
 # A legacy same-title pair must be preserved as two identities in the new forecasts.
 sql <<'SQL'
set role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select public.plan_command(gen_random_uuid(),'create','{"title":"Legacy same name","month":"2026-11-01","due_date":"2026-11-01","kind":"requirement","mode":"direct","amount_minor":3000,"recurring":true}');
select public.plan_command(gen_random_uuid(),'create','{"title":"Legacy same name","month":"2026-11-01","due_date":"2026-11-01","kind":"requirement","mode":"direct","amount_minor":5000,"recurring":true}');
reset role;
SQL
 # Model Supabase's existing confirmed owner for the read-only upgrade preflight.
 sql <<'SQL'
alter table auth.users add column email_confirmed_at timestamptz;
update auth.users set email_confirmed_at=now();
SQL
 preflight=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F "|" < supabase/checks/before-salary-migration.sql)
 printf "%s\n" "$preflight"
 if [[ "$preflight" != "t|t|t|t|t|t" ]];then echo 'Salary migration preflight failed' >&2;exit 1;fi
 guarded_sql=$(mktemp)
 guard_log=$(mktemp)
 node scripts/prepare-salary-migration.mjs "$guarded_sql"
 # Reproduce a 96-line truncated paste: BEGIN exists, COMMIT does not.
 # The connection closes with no SQL error, but none of its DDL persists.
 node --input-type=module <<'JS' | sql
import {readFileSync} from 'node:fs';
const prefix='-- Existing My Money project only; apply after all six preflight booleans are true.\n-- Contains the complete original migration 006, unchanged, inside one transaction.\nBEGIN;\n\n';
const source=readFileSync('supabase/migrations/202611170006_salary_planner.sql','utf8');
process.stdout.write((prefix+source).split('\n').slice(0,96).join('\n')+'\n');
JS
 sql <<'SQL'
do $$begin
 if to_regclass('public.credit_dues') is not null or to_regprocedure('public.billing_date(date,integer,integer,integer)') is not null then raise exception 'Truncated migration unexpectedly persisted';end if;
 raise notice 'PASS: truncated 96-line transaction reports no SQL error but rolls back on disconnect';
end$$;
SQL
 # Simulate a committed selected fragment in this disposable database only.
 node --input-type=module <<'JS' | sql
import {readFileSync} from 'node:fs';
const s=readFileSync('supabase/migrations/202611170006_salary_planner.sql','utf8');
process.stdout.write(s.slice(s.indexOf('create function public.billing_date'),s.indexOf('create function public.reverse_journal')));
JS
 if sql < "$guarded_sql" > "$guard_log" 2>&1;then echo 'FAIL: partial schema accepted' >&2;exit 1;fi
 sql <<'SQL'
-- Test fixture cleanup only. This never runs on the hosted database.
do $$begin
 if to_regprocedure('public.billing_date(date,integer,integer,integer)') is null or to_regclass('public.salary_rules') is not null then raise exception 'Partial-schema guard changed the database';end if;
 raise notice 'PASS: guarded migration refuses a partial schema without changing it';
end$$;
drop function public.billing_date(date,integer,integer,integer);
SQL
 sql < "$guarded_sql"
 if sql < "$guarded_sql" > "$guard_log" 2>&1;then echo 'FAIL: repeated migration accepted' >&2;exit 1;fi
 echo 'PASS: guarded migration refuses a second application'
 sql < supabase/tests/salary.sql
 sql < supabase/tests/salary-legacy.sql
 node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
if(!readFileSync('supabase/checks/007-complete-transaction.sql','utf8').includes(readFileSync('supabase/migrations/202611180007_record_management_income.sql','utf8')))throw Error('007 package/source drift');
JS
 sql < supabase/checks/007-complete-transaction.sql
 sql < supabase/tests/record-management.sql
 # Re-run legacy restore/API compatibility against the upgraded schema too.
 sql < supabase/tests/salary-legacy.sql
 sql < supabase/checks/diagnose-income.sql
 sql < supabase/checks/record-management-readiness.sql
 # Existing association compatibility fixture, before migration 008 conversion.
 sql <<'SQL'
set role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select public.obligation_command(gen_random_uuid(),'create','{"title":"Legacy association lifecycle","kind":"association","amount_minor":6000,"periods":3,"payout_period":3,"start_date":"2026-11-01"}');
select public.obligation_command(gen_random_uuid(),'settle',jsonb_build_object('schedule_id',(select ps.id from public.payment_schedules ps join public.obligations o on o.id=ps.obligation_id where o.title='Legacy association lifecycle' and ps.direction='pay' order by ps.due_date limit 1),'amount_minor',1000,'account_id',(select id from public.accounts where name='Upgrade sentinel')));
SQL
 node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
if(!readFileSync('supabase/checks/008-complete-transaction.sql','utf8').includes(readFileSync('supabase/migrations/202611180008_universal_item_lifecycle.sql','utf8')))throw Error('008 package/source drift');
JS
 sql < supabase/checks/008-complete-transaction.sql
 if sql < supabase/checks/008-complete-transaction.sql > "$guard_log" 2>&1;then echo 'FAIL: repeated migration008 accepted' >&2;exit 1;fi
 echo 'PASS: guarded008 refuses a second application'
 sql < supabase/tests/salary-legacy.sql
 sql < supabase/tests/universal-lifecycle.sql
 lifecycle=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F "|" < supabase/checks/universal-lifecycle-readiness.sql)
 printf "%s\n" "$lifecycle"
 if [[ "$lifecycle" == *"|f"* ]];then exit 1;fi
 node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
if(!readFileSync('supabase/checks/009-complete-transaction.sql','utf8').includes(readFileSync('supabase/migrations/202611180009_payment_allocation.sql','utf8')))throw Error('009 package/source drift');
JS
 sql < supabase/checks/009-complete-transaction.sql
 if sql < supabase/checks/009-complete-transaction.sql > "$guard_log" 2>&1;then echo 'FAIL: repeated migration009 accepted' >&2;exit 1;fi
 echo 'PASS: guarded009 refuses a second application'
 if sql < supabase/maintenance/december-cleanup-apply.sql > "$guard_log" 2>&1;then echo 'FAIL: unconfirmed cleanup accepted' >&2;exit 1;fi
 echo 'PASS: cleanup refuses destructive execution without verified backup and confirmation'
 sql < supabase/checks/payment-allocation-readiness.sql
 sql < supabase/tests/payment-allocation.sql
 sql < supabase/tests/december-cleanup-setup.sql
 node scripts/test-december-cleanup.mjs | sql
 checks=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F "|" < supabase/checks/salary-readiness.sql)
 printf "%s\n" "$checks"
 if [[ "$checks" == *"|f"* ]];then exit 1;fi
fi
if [[ "$phase" -ge 5 ]];then
 readiness=$(docker exec -i "$name" psql -U postgres -v ON_ERROR_STOP=1 -At -F "|" < supabase/checks/application-readiness.sql)
 printf "%s\n" "$readiness"
 if [[ "$readiness" == *"|f"* ]];then exit 1;fi
fi
