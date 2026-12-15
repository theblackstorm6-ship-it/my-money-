-- Compare every existing fixture row; only new nullable columns may differ.
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
do $$declare current_tables jsonb;old_tables jsonb;old_auth jsonb;begin
 select tables,auth_users into old_tables,old_auth from credit_upgrade_test.before_planner;
 current_tables:=public.export_finance()->'tables';
 current_tables:=jsonb_set(current_tables,'{accounts}',(select coalesce(jsonb_agg(value-'planner_channel'),'[]') from jsonb_array_elements(current_tables->'accounts')));
 current_tables:=jsonb_set(current_tables,'{credit_events}',(select coalesce(jsonb_agg(value-'settlement_channel'),'[]') from jsonb_array_elements(current_tables->'credit_events')));
 current_tables:=jsonb_set(current_tables,'{salary_payments}',(select coalesce(jsonb_agg(value-'payment_date'),'[]') from jsonb_array_elements(current_tables->'salary_payments')));
 current_tables:=jsonb_set(current_tables,'{obligation_payments}',(select coalesce(jsonb_agg(value-'payment_date'),'[]') from jsonb_array_elements(current_tables->'obligation_payments')));
 if current_tables<>old_tables then raise exception '012 changed pre-existing financial rows';end if;
 if (select jsonb_agg(to_jsonb(u)) from auth.users u)<>old_auth then raise exception '012 changed Auth';end if;
 raise notice 'PASS: 012 preserves every old financial row, notes, channel and Auth user';
end$$;
