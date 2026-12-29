-- Partial income receipts. Additive: no stored payment, journal or balance is changed.
-- Apply once after 015. planner_receipt keeps its behavior unless keep_remaining is sent:
--   true  = the rest is still expected this month; false = the rest is not coming.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$BEGIN
 IF to_regprocedure('public.salary_snapshot_v14(date,jsonb)') IS NULL THEN RAISE EXCEPTION 'Apply migration 015 first';END IF;
 IF to_regprocedure('public.salary_snapshot_v15(date,jsonb)') IS NOT NULL THEN RAISE EXCEPTION 'Migration 016 already installed';END IF;
END$$;
CREATE OR REPLACE FUNCTION public.planner_receipt(p_key uuid,p_data jsonb,p_previous uuid default null) returns jsonb language plpgsql set search_path='' as $$
declare uid uuid:=auth.uid();old public.salary_payments%rowtype;item jsonb;sid uuid;m date;amount bigint;target bigint;aid uuid;contra uuid;tid uuid;pid uuid;channel text;day date;income boolean;remaining bigint;oid uuid;ps public.payment_schedules%rowtype;keep boolean:=(p_data->>'keep_remaining')::boolean;open_target bigint;
begin
 if uid is null or not public.is_owner() then raise exception 'Access denied' using errcode='42501';end if;
 channel:=coalesce(p_data->>'payment_channel','debit');aid:=public.planner_clearing(channel);
 amount:=(p_data->>'amount_minor')::bigint;day:=coalesce((p_data->>'date')::date,(now() at time zone 'Africa/Cairo')::date);
 if day>(now() at time zone 'Africa/Cairo')::date then raise exception 'CW_FUTURE';end if;
 if p_previous is not null then select * into old from public.salary_payments where user_id=uid and id=p_previous and not voided;if not found or old.card_event_id is not null then raise exception 'PL_RECEIPT';end if;sid:=old.series_id;m:=old.month;
 else sid:=(p_data->>'series_id')::uuid;m:=(p_data->>'month')::date;end if;
 select value into item from jsonb_array_elements(public.salary_occurrences(m)) where value->>'series_id'=sid::text;
 if item is null or item->>'method'<>'cash' then raise exception 'PL_RECEIPT';end if;
 income:=item->>'kind'='income';remaining:=(item->>'remaining_minor')::bigint;
 if amount is null or amount<0 or amount>1000000000000 or amount=0 and (not income or coalesce(keep,false)) then raise exception 'CW_AMOUNT';end if;
 if p_previous is null and (remaining<=0 or coalesce((item->>'cancelled')::boolean,false)) then raise exception 'Restore the occurrence before paying';end if;
 if p_previous is not null then
  if old.transaction_id is not null then perform public.reverse_journal(gen_random_uuid(),old.transaction_id);else update public.salary_payments set voided=true where id=old.id;end if;
  -- What this receipt may cover: the plan less every other receipt of the month.
  open_target:=greatest((coalesce(item->>'planned_minor',item->>'amount_minor'))::bigint-greatest((item->>'settled_minor')::bigint-old.target_minor,0),0);
  target:=case when income and keep and open_target>0 then least(amount,open_target) when income and not keep then greatest(open_target,old.target_minor) when income then old.target_minor else least(amount,greatest((coalesce(item->>'planned_minor',item->>'amount_minor'))::bigint-greatest((item->>'settled_minor')::bigint-old.target_minor,0),old.target_minor)) end;
 else target:=case when income and not coalesce(keep,false) then remaining else least(amount,remaining) end;end if;
 select sr.legacy_obligation_id into oid from public.salary_rules sr join public.obligations o on o.id=sr.legacy_obligation_id where sr.user_id=uid and sr.series_id=sid and o.kind='association' and o.cancelled_at is null limit 1;
 if oid is not null then select * into ps from public.payment_schedules where user_id=uid and obligation_id=oid and direction=case when income then 'receive' else 'pay' end and date_trunc('month',due_date)::date=m;end if;
 if amount>0 then
  if ps.id is not null then
   contra:=(select ledger_account_id from public.obligations where id=oid and user_id=uid);
   tid:=public.obligation_journal(p_key,'association',amount,case when income then aid else contra end,case when income then contra else aid end,item->>'title');
   insert into public.obligation_payments(user_id,schedule_id,transaction_id,amount_minor,payment_date) values(uid,ps.id,tid,amount,day);
  else
   insert into public.accounts(user_id,name,kind) values(uid,case when income then 'income' else 'expense' end,case when income then 'income' else 'expense' end) on conflict(user_id,kind) where kind in('income','expense','equity') do nothing;
   select id into contra from public.accounts where user_id=uid and kind=case when income then 'income' else 'expense' end;
   -- Income/expense metadata keeps the existing transaction shape; the contra is an internal clearing account.
   insert into public.transactions(user_id,idempotency_key,request,kind,amount_minor,description,source_id,destination_id) values(uid,p_key,p_data,case when income then 'income' else 'expense' end,amount,item->>'title',case when not income then aid end,case when income then aid end) returning id into tid;
   insert into public.ledger_entries(user_id,transaction_id,account_id,amount_minor) values(uid,tid,case when income then aid else contra end,amount),(uid,tid,case when income then contra else aid end,-amount);
  end if;
 end if;
 insert into public.salary_payments(user_id,series_id,month,amount_minor,target_minor,snapshot,transaction_id,payment_channel,payment_date) values(uid,sid,m,amount,target,case when p_previous is null then item else old.snapshot end,tid,channel,day) returning id into pid;
 if p_data ? 'notes' then perform public.save_financial_note('payment',pid,p_data->>'notes');end if;
 return jsonb_build_object('id',pid,'transaction_id',tid);
end$$;
REVOKE ALL ON FUNCTION public.planner_receipt(uuid,jsonb,uuid) FROM public,anon,authenticated;

-- Advertise the capability; every existing figure is passed through unchanged.
ALTER FUNCTION public.salary_snapshot(date,jsonb) RENAME TO salary_snapshot_v15;
REVOKE ALL ON FUNCTION public.salary_snapshot_v15(date,jsonb) FROM public,anon,authenticated;
CREATE FUNCTION public.salary_snapshot(p_month date,p_scenario jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$BEGIN
 IF auth.uid() IS NULL OR NOT public.is_owner() THEN RAISE EXCEPTION 'Access denied' USING errcode='42501';END IF;
 RETURN public.salary_snapshot_v15(p_month,p_scenario)||'{"income_receipt_version":16}'::jsonb;
END$$;
REVOKE ALL ON FUNCTION public.salary_snapshot(date,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.salary_snapshot(date,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
