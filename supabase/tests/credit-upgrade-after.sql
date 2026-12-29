-- Verify 011 preserved every original row and the legacy statement calculation.
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
do $$declare current_tables jsonb;old_tables jsonb;old_statements jsonb;old_auth jsonb;begin
 select tables,statements,auth_users into old_tables,old_statements,old_auth from credit_upgrade_test.before;
 current_tables:=public.export_finance()->'tables';
 current_tables:=jsonb_set(current_tables,'{credit_events}',(select coalesce(jsonb_agg(value-'category'),'[]') from jsonb_array_elements(current_tables->'credit_events')));
 current_tables:=jsonb_set(current_tables,'{card_statements}',(select coalesce(jsonb_agg(value-'bank_reported'-'minimum_minor'),'[]') from jsonb_array_elements(current_tables->'card_statements')));
 if current_tables<>old_tables then raise exception 'Migration modified existing financial data';end if;
 if (select jsonb_agg(to_jsonb(s)) from public.statement_balances s where s.user_id=auth.uid())<>old_statements then raise exception 'Migration reinterpreted old statements';end if;
 if (select jsonb_agg(to_jsonb(u)) from auth.users u)<>old_auth then raise exception 'Migration changed Auth users';end if;
 raise notice 'PASS: upgrade preserves every existing financial row, old statement results, notes and Auth users';
end$$;
