-- Existing project's SQL Editor as postgres. Read-only; works after 006 or 007.
-- Change ONLY the selected month below to the month showing the unexpected total.
-- Does not return passwords, tokens, Auth user IDs or change financial records.
-- Owner context is local to the final SELECT's implicit transaction.
-- Keep the data SELECT last so Supabase displays its rows rather than a COMMIT status.
DO $$begin
 if (select count(*) from public.authorized_users)<>1 then raise exception 'Expected exactly one existing authorized owner';end if;
end$$;
with selected_month as (
 select DATE '2026-12-01' as month
), owner_context as materialized (
 select m.month,set_config('request.jwt.claim.sub',u.user_id::text,true) claim_sub,
  set_config('request.jwt.claims',jsonb_build_object('sub',u.user_id,'role','authenticated')::text,true) claim_json
 from selected_month m cross join public.authorized_users u
), snapshot as materialized (
 select month,public.salary_snapshot(month) as s from owner_context where claim_sub<>'' and claim_json<>'' 
), rows as (
 select 1 sort,'income_component' section,month,i->>'title' title,
  case when i->>'legacy_plan_id' is not null then 'legacy/imported plan' else 'manual salary/income rule' end source,
  i->>'income_type' income_type,(i->>'amount_minor')::numeric/100 expected_egp,
  (i->>'paid_minor')::numeric/100 confirmed_egp,(i->>'effective_income_minor')::numeric/100 effective_egp,
  i->>'series_id' record_reference,
  jsonb_build_object('recurring',i->'recurring','original_base_egp',coalesce((i->>'base_minor')::numeric,0)/100,'due_date',i->>'due_date','legacy_plan_reference',i->>'legacy_plan_id','same_title_source_count',(select count(*) from jsonb_array_elements(s->'items') other where other->>'kind'='income' and lower(other->>'title')=lower(i->>'title'))) details
 from snapshot cross join lateral jsonb_array_elements(s->'items') i where i->>'kind'='income'
 union all
 select 2,'other_collection',x.month,sc.title,'existing receivable/association schedule','collection',sc.amount_minor::numeric/100,sc.paid_minor::numeric/100,sc.amount_minor::numeric/100,sc.id::text,jsonb_build_object('due_date',sc.due_date,'kind',sc.kind)
 from snapshot x join public.schedule_balances sc on date_trunc('month',sc.due_date)::date=x.month and sc.user_id=auth.uid() and sc.direction='receive'
 where not exists(select 1 from public.credit_events ce where ce.legacy_obligation_id=sc.obligation_id and not ce.cancelled)
 union all
 select 3,'api_total',month,'API expected versus after-confirmation totals','salary_snapshot','total',(s->>'estimated_income_minor')::numeric/100,null,(s->>'effective_income_minor')::numeric/100,null,jsonb_build_object('remaining_salary_egp',(s->>'remaining_minor')::numeric/100)
 from snapshot
 union all
 select 4,'stored_rule_version',x.month,r.title,case when r.legacy_plan_id is null then 'manual rule' else 'legacy/imported rule' end,r.income_type,r.amount_minor::numeric/100,null,null,r.series_id::text,jsonb_build_object('effective_from',r.effective_from,'effective_to',r.effective_to,'archived',r.archived,'recurring',r.recurring)
 from snapshot x join public.salary_rules r on r.user_id=auth.uid() and r.kind='income'
 union all
 select 5,'month_override',x.month,r.title,'salary_overrides',r.income_type,(o.patch->>'amount_minor')::numeric/100,null,null,o.series_id::text,o.patch-'user_id'
 from snapshot x join public.salary_overrides o on o.month=x.month and o.user_id=auth.uid()
 join lateral(select sr.title,sr.income_type from public.salary_rules sr where sr.user_id=auth.uid() and sr.series_id=o.series_id and sr.kind='income' order by sr.effective_from desc limit 1) r on true
)
select section,month,title,source,income_type,expected_egp,confirmed_egp,effective_egp,record_reference,details
from rows order by sort,title,record_reference;
