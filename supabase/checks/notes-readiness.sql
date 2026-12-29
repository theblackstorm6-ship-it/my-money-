select 'notes_table_rls' as check_name,coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.financial_notes')),false) as passed
union all select 'notes_command',to_regprocedure('public.salary_command_v9(uuid,text,jsonb)') is not null
union all select 'atomic_transaction_notes',to_regprocedure('public.post_transaction_with_notes(uuid,text,bigint,uuid,uuid,text,text,text,text)') is not null
union all select 'notes_private_write',not has_table_privilege('authenticated','public.financial_notes','INSERT') and not has_table_privilege('anon','public.financial_notes','SELECT')
union all select 'private_note_helper',not has_function_privilege('authenticated','public.save_financial_note(text,uuid,text,date,text)','EXECUTE');
