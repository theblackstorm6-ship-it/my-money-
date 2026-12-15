-- Synthetic fixtures only, never hosted financial data.
INSERT INTO auth.users(id) VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd'),('dddddddd-dddd-4ddd-8ddd-ddddddddddd2');
INSERT INTO public.authorized_users VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
CREATE FUNCTION pg_temp.rs_assert(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',label;END IF;RAISE NOTICE 'PASS: %',label;END$$;
CREATE FUNCTION pg_temp.rs_item(sid uuid,mo date) RETURNS jsonb LANGUAGE sql AS $$SELECT value FROM jsonb_array_elements(public.salary_occurrences(mo)) WHERE value->>'series_id'=sid::text$$;
CREATE FUNCTION pg_temp.rs_edit(sid uuid,mo date,sc text,patch jsonb,policy text DEFAULT 'replace_changed') RETURNS jsonb LANGUAGE plpgsql AS $$DECLARE data jsonb;preview jsonb;BEGIN
 data:=patch||jsonb_build_object('series_id',sid,'month',mo,'scope',sc,'override_policy',policy);preview:=public.recurring_edit_preview(data);
 RETURN public.recurring_edit_command(gen_random_uuid(),'edit',data||jsonb_build_object('expected',preview->>'token'));
END$$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',false);
DO $$
#variable_conflict use_variable
DECLARE sid uuid;paid_sid uuid;card uuid;mo date:=date_trunc('month',now() AT TIME ZONE 'Africa/Cairo')::date;past date;later date;far date;data jsonb;p jsonb;r jsonb;k uuid;before jsonb;before_note text;payload jsonb;txt text;n integer;second_sid uuid;financial_before jsonb;
BEGIN
 past:=(mo-interval '1 month')::date;later:=(mo+interval '1 month')::date;far:=(mo+interval '24 months')::date;
 r:=public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',past,'title','Existing household','kind','obligation','amount_minor',10000,'recurring',true,'method','cash','payment_channel','cash','due_day',28,'emoji','home','notes','Original notes'));
 sid:=(r->>'series_id')::uuid;
 PERFORM pg_temp.rs_assert(sid IS NOT NULL,'test uses a pre-existing recurring identity');
 before:=pg_temp.rs_item(sid,past);
 PERFORM pg_temp.rs_edit(sid,mo,'month','{"amount_minor":12000}');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(sid,mo)->>'planned_minor'='12000' AND pg_temp.rs_item(sid,later)->>'planned_minor'='10000','month-only edit changes exactly one occurrence');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(sid,past)=before,'earlier historical month remains byte-for-byte identical');
 -- An unrelated monthly title/icon must survive a later amount-only series edit.
 PERFORM public.salary_command(gen_random_uuid(),'item_edit',jsonb_build_object('series_id',sid,'month',later,'scope','month','title','Custom future title','emoji','i010','amount_minor',13000));
 PERFORM public.salary_command(gen_random_uuid(),'notes_set',jsonb_build_object('entity','salary_rule','target_id',sid,'month',later,'scope','month','notes','Custom future notes'));
 data:=jsonb_build_object('series_id',sid,'month',mo,'scope','forward','amount_minor',15000);
 p:=public.recurring_edit_preview(data);
 PERFORM pg_temp.rs_assert(jsonb_array_length(p->'override_conflicts')>0,'preview lists future conflicting override fields');
 r:=public.recurring_edit_command(gen_random_uuid(),'edit',data||jsonb_build_object('expected',p->>'token'));
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(sid,mo)->>'planned_minor'='15000' AND pg_temp.rs_item(sid,later)->>'planned_minor'='15000','forward default updates selected and future conflicting amounts');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(sid,later)->>'title'='Custom future title' AND pg_temp.rs_item(sid,later)->>'emoji'='i010','unrelated future title and icon overrides survive');
 PERFORM pg_temp.rs_assert((public.salary_snapshot(later)->'notes') @> jsonb_build_array(jsonb_build_object('target_id',sid,'notes','Custom future notes')),'amount-only edit preserves future note customization');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(sid,far)->>'planned_minor'='15000','not-yet-generated months use the edited template');
 PERFORM pg_temp.rs_assert((pg_temp.rs_item(sid,past)-'effective_to')=(before-'effective_to'),'forward edit preserves earlier values (version boundary may close)');
 -- Keep policy is explicit: selected month changes; future override is an exception.
 PERFORM public.salary_command(gen_random_uuid(),'item_edit',jsonb_build_object('series_id',sid,'month',later,'scope','month','amount_minor',17000));
 PERFORM pg_temp.rs_edit(sid,mo,'forward','{"amount_minor":16000}','keep');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(sid,mo)->>'planned_minor'='16000' AND pg_temp.rs_item(sid,later)->>'planned_minor'='17000' AND pg_temp.rs_item(sid,far)->>'planned_minor'='16000','keep policy preserves explicit future overrides while updating the template');
 -- Paid future month freezes all properties, including its resolved series note.
 PERFORM public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('planner',true,'series_id',sid,'month',later,'amount_minor',1000,'payment_channel','cash','date',(now() AT TIME ZONE 'Africa/Cairo')::date));
 before:=pg_temp.rs_item(sid,later);before_note:='Custom future notes';
 SELECT jsonb_agg(to_jsonb(payment_row)) INTO financial_before FROM public.salary_payments payment_row WHERE user_id=auth.uid();

 data:=jsonb_build_object('series_id',sid,'month',mo,'scope','series','amount_minor',18000,'title','Updated household','category','home','emoji','i001','payment_channel','debit','notes','New series note');
 p:=public.recurring_edit_preview(data);
 PERFORM pg_temp.rs_assert((p->'protected_months') @> jsonb_build_array(jsonb_build_object('month',later,'reason','paid')),'preview explicitly excludes a partially paid future month');
 PERFORM public.recurring_edit_command(gen_random_uuid(),'edit',data||jsonb_build_object('expected',p->>'token'));
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(sid,later)->>'title'=before->>'title' AND pg_temp.rs_item(sid,later)->>'planned_minor'=before->>'planned_minor' AND pg_temp.rs_item(sid,later)->>'payment_channel'=before->>'payment_channel' AND pg_temp.rs_item(sid,later)->>'emoji'=before->>'emoji','entire series preserves confirmed month properties and amounts');
 PERFORM pg_temp.rs_assert((public.salary_snapshot(later)->'notes') @> jsonb_build_array(jsonb_build_object('target_id',sid,'scope','month','notes',before_note)),'paid month resolved notes are pinned without changing payment notes');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(sid,far)->>'title'='Updated household' AND pg_temp.rs_item(sid,far)->>'category'='home' AND pg_temp.rs_item(sid,far)->>'payment_channel'='debit','whole series updates name, category, icon and payment method for unpaid future months');
 PERFORM pg_temp.rs_assert((public.salary_snapshot(far)#>>'{allocation,debit_planned_minor}')::numeric>=18000,'future allocations recalculate from persisted series data');
 PERFORM pg_temp.rs_assert((SELECT jsonb_agg(to_jsonb(payment_row)) FROM public.salary_payments payment_row WHERE user_id=auth.uid())=financial_before,'all confirmed payment rows and their snapshots are unchanged');
 -- Entire scope from a later selected month also updates current eligible months.
 PERFORM pg_temp.rs_edit(sid,far,'series','{"amount_minor":19000}');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(sid,mo)->>'planned_minor'='19000','entire series includes eligible current months before the selected future month');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(sid,past)->>'title'='Existing household' AND pg_temp.rs_item(sid,past)->>'planned_minor'='10000','entire-series editing never rewrites historical months');
 -- Pre-existing future rule versions retain unrelated fields as well as monthly patches.
 r:=public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',mo,'title','Versioned series','kind','obligation','amount_minor',10000,'recurring',true,'method','cash','payment_channel','cash','due_day',28,'emoji','home'));
 second_sid:=(r->>'series_id')::uuid;
 PERFORM public.salary_command(gen_random_uuid(),'item_edit',jsonb_build_object('series_id',second_sid,'month',later,'scope','forward','title','Future version name','amount_minor',17000));
 PERFORM pg_temp.rs_edit(second_sid,mo,'forward','{"amount_minor":18000}');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(second_sid,mo)->>'planned_minor'='18000' AND pg_temp.rs_item(second_sid,later)->>'planned_minor'='18000' AND pg_temp.rs_item(second_sid,later)->>'title'='Future version name','existing future versions receive only changed fields and retain unrelated names');
 PERFORM public.salary_command(gen_random_uuid(),'item_cancel_occurrence',jsonb_build_object('series_id',second_sid,'month',later));
 PERFORM pg_temp.rs_edit(second_sid,mo,'forward','{"amount_minor":18500}');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(second_sid,later)->>'cancelled'='true' AND pg_temp.rs_item(second_sid,later)->>'remaining_minor'='0','bulk edit does not reactivate a cancelled occurrence');
 -- Turning recurrence off changes the template, without losing paid future history.
 PERFORM pg_temp.rs_edit(second_sid,mo,'forward','{"recurring":false}');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(second_sid,far) IS NULL,'turning recurrence off does not generate phantom future months');
 PERFORM pg_temp.rs_edit(second_sid,mo,'forward','{"recurring":true}');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(second_sid,far)->>'planned_minor'='18500','recurrence can resume from the existing identity without duplicates');
 -- Changes stop at the existing end/stop boundary, including future display metadata.
 before:=pg_temp.rs_item(second_sid,far);
 PERFORM public.salary_command(gen_random_uuid(),'item_stop',jsonb_build_object('series_id',second_sid,'month',later));
 PERFORM pg_temp.rs_edit(second_sid,mo,'forward','{"title":"Before stop only"}');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(second_sid,far)->>'title'=before->>'title' AND pg_temp.rs_item(second_sid,far)->>'cancelled'='true','stopped future template keeps its old display fields and is not reactivated');
 -- Switching an unpaid plan to Credit changes forecasts, never posts a purchase or repayment.
 card:=(public.salary_command(gen_random_uuid(),'credit_configure',jsonb_build_object('name','Scope card','limit_minor',1000000,'available_minor',1000000,'statement_day',31,'due_day',10,'due_offset',1,'opening_due',mo))->>'id')::uuid;
 r:=public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',mo,'title','Credit scope series','kind','obligation','amount_minor',20000,'recurring',true,'method','cash','payment_channel','cash','due_day',28));paid_sid:=(r->>'series_id')::uuid;
 SELECT count(*) INTO n FROM public.transactions WHERE user_id=auth.uid();
 PERFORM pg_temp.rs_edit(paid_sid,mo,'forward',jsonb_build_object('method','visa','card_id',card,'payment_channel',NULL));
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(paid_sid,far)->>'method'='visa' AND (public.salary_snapshot(later)->>'card_commitment_minor')::numeric=20000,'Credit forecast shifts to the card due month exactly once');
 PERFORM pg_temp.rs_assert((SELECT count(*) FROM public.transactions WHERE user_id=auth.uid())=n AND (public.credit_card_details(card)#>>'{profile,balance_minor}')='0','scope changes never fabricate financial postings or card balances');
 -- A series created this month with no other versions retains its identity after recurrence stops.
 r:=public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month',mo,'title','Single-version recurrence','kind','obligation','amount_minor',10000,'method','cash','payment_channel','cash','recurring',true,'due_day',28));second_sid:=(r->>'series_id')::uuid;
 PERFORM pg_temp.rs_edit(second_sid,mo,'forward','{"recurring":false}');
 PERFORM pg_temp.rs_assert((SELECT value->>'recurring_series' FROM jsonb_array_elements(public.salary_snapshot(mo)->'items') WHERE value->>'series_id'=second_sid::text)='true','existing audit retains series editing identity after recurrence is turned off');
 PERFORM pg_temp.rs_edit(second_sid,mo,'forward','{"recurring":true}');
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(second_sid,far)->>'planned_minor'='10000','a single-version stopped template can resume without creating a duplicate item');
 PERFORM public.salary_command(gen_random_uuid(),'item_edit',jsonb_build_object('series_id',second_sid,'month',mo,'amount_minor',11000));
 PERFORM pg_temp.rs_assert(pg_temp.rs_item(second_sid,mo)->>'planned_minor'='11000' AND pg_temp.rs_item(second_sid,far)->>'planned_minor'='11000','legacy API defaults to forward instead of silently creating a month-only override');
 -- Stale preview and idempotent repeated confirmation.
 data:=jsonb_build_object('series_id',sid,'month',mo,'scope','forward','amount_minor',20000);
 p:=public.recurring_edit_preview(data);k:=gen_random_uuid();
 r:=public.recurring_edit_command(k,'edit',data||jsonb_build_object('expected',p->>'token'));
 SELECT count(*) INTO n FROM public.salary_rules WHERE user_id=auth.uid() AND series_id=sid;
 PERFORM pg_temp.rs_assert(public.recurring_edit_command(k,'edit',data||jsonb_build_object('expected',p->>'token'))=r AND (SELECT count(*) FROM public.salary_rules WHERE user_id=auth.uid() AND series_id=sid)=n,'retry returns the same result with no duplicate rules or identities');
 BEGIN PERFORM public.recurring_edit_command(gen_random_uuid(),'edit',data||jsonb_build_object('expected',p->>'token'));RAISE EXCEPTION 'Expected stale failure';EXCEPTION WHEN OTHERS THEN IF sqlerrm='Expected stale failure' THEN RAISE;END IF;PERFORM pg_temp.rs_assert(sqlerrm='RS_STALE','stale preview is rejected before any write');END;
 data:=jsonb_build_object('series_id',sid,'month',later,'scope','month','amount_minor',99999);p:=public.recurring_edit_preview(data);
 PERFORM pg_temp.rs_assert(NOT (p->>'eligible')::boolean,'paid occurrence cannot be rewritten with month-only scope');
 before:=public.export_finance()->'tables';
 BEGIN PERFORM public.recurring_edit_command(gen_random_uuid(),'edit',data||jsonb_build_object('expected',p->>'token'));RAISE EXCEPTION 'Expected protection failure';EXCEPTION WHEN OTHERS THEN IF sqlerrm='Expected protection failure' THEN RAISE;END IF;PERFORM pg_temp.rs_assert(sqlerrm='RS_PROTECTED','protected edit is rejected rather than partially applied');END;
 PERFORM pg_temp.rs_assert((public.export_finance()->'tables')=before,'failed protected edit leaves every financial row unchanged');
 payload:=public.export_finance();txt:=payload::text;PERFORM public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',txt,'sha256',encode(sha256(convert_to(txt,'UTF8')),'hex')));
 PERFORM pg_temp.rs_assert(payload->>'schema_version'='14','version 14 backup supports category and all scoped overrides');
END$$;
SELECT set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-ddddddddddd2',false);
DO $$BEGIN
 BEGIN PERFORM public.recurring_edit_preview('{}');RAISE EXCEPTION 'Expected denial';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.recurring_edit_command(gen_random_uuid(),'edit','{}');RAISE EXCEPTION 'Expected denial';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 RAISE NOTICE 'PASS: unauthorized recurring preview and mutation are denied';
END$$;

