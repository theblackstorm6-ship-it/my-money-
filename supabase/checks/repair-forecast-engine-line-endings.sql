-- One-time formatting repair for the exact production definition reviewed in December 2026.
-- Does not execute the forecast engine or read/write financial tables.
-- The original preflight and migration-014 input hashes remain unchanged.
BEGIN;
DO $repair$
DECLARE
  target oid := to_regprocedure('public.salary_snapshot_v6(date,jsonb)');
  source_body text;
  canonical_body text;
  definition text;
  actual_hash text;
  before_metadata jsonb;
  after_metadata jsonb;
  approved_lf constant text := 'e5454827c67f9ffa775378d264120c029e80ad14d344b7f30d681cfee107a78a';
  reviewed_crlf constant text := '5f51530b3a53a3347004a72c245476889c2587f111f3ba397e79a09987d01e82';
BEGIN
  IF target IS NULL THEN
    RAISE EXCEPTION 'Forecast function is missing. Nothing changed.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('my-money:forecast-line-endings',0));
  SELECT p.prosrc,
    (to_jsonb(p)-ARRAY['prosrc','proargdefaults']) ||
      jsonb_build_object('argument_defaults',pg_get_expr(p.proargdefaults,0),
                         'comment',obj_description(p.oid,'pg_proc'))
  INTO source_body,before_metadata
  FROM pg_proc p WHERE p.oid=target;
  actual_hash := encode(sha256(convert_to(source_body,'UTF8')),'hex');

  IF actual_hash=approved_lf THEN
    RAISE NOTICE 'FORECAST_ENGINE_ALREADY_CANONICAL';
    RETURN;
  END IF;
  IF actual_hash<>reviewed_crlf THEN
    RAISE EXCEPTION 'Function differs from the reviewed production definition. Nothing changed.';
  END IF;
  canonical_body := replace(source_body,chr(13)||chr(10),chr(10));
  IF encode(sha256(convert_to(canonical_body,'UTF8')),'hex')<>approved_lf THEN
    RAISE EXCEPTION 'Canonical source does not match the approved hash. Nothing changed.';
  END IF;
  IF octet_length(source_body)<>13622 OR octet_length(canonical_body)<>13532 THEN
    RAISE EXCEPTION 'Unexpected source length. Nothing changed.';
  END IF;

  definition := pg_get_functiondef(target);
  IF length(definition)-length(replace(definition,source_body,''))<>length(source_body) THEN
    RAISE EXCEPTION 'Cannot safely identify the exact function body. Nothing changed.';
  END IF;
  -- Preserve the complete existing declaration, owner, permissions and defaults.
  -- Replace ONLY the verified function body with its exact LF counterpart.
  EXECUTE replace(definition,source_body,canonical_body);

  SELECT (to_jsonb(p)-ARRAY['prosrc','proargdefaults']) ||
      jsonb_build_object('argument_defaults',pg_get_expr(p.proargdefaults,0),
                         'comment',obj_description(p.oid,'pg_proc'))
  INTO after_metadata FROM pg_proc p
  WHERE p.oid=to_regprocedure('public.salary_snapshot_v6(date,jsonb)');
  IF after_metadata IS DISTINCT FROM before_metadata THEN
    RAISE EXCEPTION 'Function metadata changed unexpectedly; repair rolled back.';
  END IF;
  IF (SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex')
      FROM pg_proc WHERE oid=target) IS DISTINCT FROM approved_lf THEN
    RAISE EXCEPTION 'Final exact hash verification failed; repair rolled back.';
  END IF;
  RAISE NOTICE 'FORECAST_ENGINE_LINE_ENDINGS_NORMALIZED';
END
$repair$;
COMMIT;
