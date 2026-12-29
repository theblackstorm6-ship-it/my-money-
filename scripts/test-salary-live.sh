#!/usr/bin/env bash
# Real local PostgreSQL/PostgREST; synthetic Auth identity only. Never connects to hosted Supabase.
set -euo pipefail
name="salary-live-$$"
cleanup(){ docker rm -fv "$name-api" "$name-db" >/dev/null 2>&1 || true;docker network rm "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker network create "$name" >/dev/null
docker run --tmpfs /var/lib/postgresql/data:rw --network "$name" --name "$name-db" -e POSTGRES_PASSWORD=test-only-password -d postgres:17 >/dev/null
for attempt in {1..60};do if docker exec "$name-db" pg_isready -U postgres >/dev/null 2>&1;then break;fi;sleep 1;done
sql(){ docker exec -i "$name-db" psql -U postgres -v ON_ERROR_STOP=1; }
sql < tests/integration/bootstrap.sql
sql <<'SQL'
create or replace function auth.uid() returns uuid language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid$$;
SQL
for file in supabase/migrations/*.sql;do sql < "$file";done
sql <<'SQL'
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222'),('33333333-3333-4333-8333-333333333333'),('44444444-4444-4444-8444-444444444444'),('55555555-5555-4555-8555-555555555555');
insert into public.authorized_users values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222'),('33333333-3333-4333-8333-333333333333'),('44444444-4444-4444-8444-444444444444'),('55555555-5555-4555-8555-555555555555');
SQL
docker run --network "$name" --name "$name-api" -p 127.0.0.1:55434:3000 -e "PGRST_DB_URI=postgres://postgres:test-only-password@$name-db:5432/postgres" -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET=salary-live-test-only-secret-0000000000000000 -d postgrest/postgrest:v13.0.7 >/dev/null
for attempt in {1..60};do if curl -fsS http://127.0.0.1:55434/ >/dev/null 2>&1;then break;fi;sleep 1;done
curl -fsS http://127.0.0.1:55434/ >/dev/null
SALARY_API_BASE=http://127.0.0.1:55434 npx playwright test --config playwright.salary.config.ts
