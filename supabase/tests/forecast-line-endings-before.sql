-- Disposable fixture only. Recreate the exact reviewed production CRLF variant.
CREATE SCHEMA line_ending_test;
CREATE FUNCTION line_ending_test.assert_true(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',label;END IF;RAISE NOTICE 'PASS: %',label;END$$;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
CREATE TABLE line_ending_test.before_data AS SELECT
 public.export_finance()->'tables' financial_tables,
 public.salary_snapshot('2026-12-01') forecast,
 (SELECT jsonb_agg(to_jsonb(u) ORDER BY id) FROM auth.users u) auth_users,
 (SELECT jsonb_agg(to_jsonb(u) ORDER BY user_id) FROM public.authorized_users u) authorized_users;
DO $$DECLARE target oid:=to_regprocedure('public.salary_snapshot_v6(date,jsonb)');body text;definition text;BEGIN
 SELECT prosrc INTO body FROM pg_proc WHERE oid=target;
 PERFORM line_ending_test.assert_true(encode(sha256(convert_to(body,'UTF8')),'hex')='e5454827c67f9ffa775378d264120c029e80ad14d344b7f30d681cfee107a78a','fixture starts with original approved LF source');
 definition:=pg_get_functiondef(target);EXECUTE replace(definition,body,replace(body,chr(10),chr(13)||chr(10)));
 PERFORM line_ending_test.assert_true((SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') FROM pg_proc WHERE oid=target)='5f51530b3a53a3347004a72c245476889c2587f111f3ba397e79a09987d01e82','fixture reproduces exact uploaded production body hash and CRLF bytes');
END$$;
CREATE TABLE line_ending_test.metadata_before AS SELECT
 (to_jsonb(p)-ARRAY['prosrc','proargdefaults'])||jsonb_build_object('argument_defaults',pg_get_expr(p.proargdefaults,0),'comment',obj_description(p.oid,'pg_proc')) metadata
 FROM pg_proc p WHERE oid=to_regprocedure('public.salary_snapshot_v6(date,jsonb)');
