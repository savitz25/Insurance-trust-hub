-- INS-THUNDERSTORM-001A-R5 refresh protection
-- Status: NOT APPLIED. NOT AUTHORIZED.
-- Install after the backfill cursors return 0 and 06-verify-counts.sql passes.
-- One provider and one jurisdiction are recomputed. This file does not scan
-- the published population. A missing source row or a failed read keeps the
-- stored membership. manual_exception rows are left in place.
-- An unchanged class, source, and license set does not rewrite the row.
-- DELETE of a promotion or source row retires that one non-manual membership
-- in the same statement. If that retire fails, the source delete is rolled back.
-- An update-trigger error does not roll back the source write and does not
-- clear the stored membership.
-- Unverified providers stay in the table. Directory reads still require
-- providers.verified. This file does not mass-delete memberships.
-- On SQLSTATE 55P03, stop. Do not raise lock_timeout.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.

SET lock_timeout = '3s';
SET statement_timeout = '15s';

CREATE OR REPLACE FUNCTION public.r5_refresh_provider_membership(
  p_provider_id uuid,
  p_jurisdiction text
) RETURNS text
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  existing_source text;
  source_id text;
  source_table text;
  class_text text;
  evidence text;
  numbers text[];
  written integer := 0;
BEGIN
  SELECT membership.source_table
    INTO existing_source
  FROM public.provider_discovery_membership AS membership
  WHERE membership.provider_id = p_provider_id
    AND membership.jurisdiction = p_jurisdiction;

  IF existing_source = 'manual_exception' THEN
    RETURN 'kept_manual';
  END IF;

  IF p_jurisdiction = 'FL' THEN
    SELECT dp.id::text, 'dfs_producers',
           public.r5_discovery_class('FL', dp.lines_of_authority, ARRAY[]::text[], NULL),
           CASE
             WHEN public.r5_discovery_class('FL', dp.lines_of_authority, ARRAY[]::text[], NULL) = 'unresolved'
              AND cardinality(dp.lines_of_authority) = 0 THEN 'absent'
             WHEN public.r5_discovery_class('FL', dp.lines_of_authority, ARRAY[]::text[], NULL) = 'unresolved' THEN 'loa_only'
             ELSE 'class'
           END,
           public.r5_fold_license_numbers(p.license_info, dp.license_number)
      INTO source_id, source_table, class_text, evidence, numbers
    FROM public.providers AS p
    JOIN public.dfs_provider_promotions AS dpp ON dpp.provider_id = p.id
    JOIN public.dfs_producers AS dp ON dp.id = dpp.producer_id
    WHERE p.id = p_provider_id;
  ELSIF p_jurisdiction = 'TX' THEN
    SELECT tp.id::text, 'tdi_producers',
           public.r5_discovery_class('TX', tp.license_types, tp.qualifications, NULL),
           'class',
           public.r5_fold_license_numbers(p.license_info, tp.license_number)
      INTO source_id, source_table, class_text, evidence, numbers
    FROM public.providers AS p
    JOIN public.tdi_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.tdi_producers AS tp ON tp.id = bridge.producer_id
    WHERE p.id = p_provider_id;
  ELSIF p_jurisdiction = 'NV' THEN
    SELECT np.id::text, 'nv_producers',
           public.r5_discovery_class('NV', np.license_types, np.qualifications, np.firm_license_type),
           'class',
           public.r5_fold_license_numbers(p.license_info, np.license_number)
      INTO source_id, source_table, class_text, evidence, numbers
    FROM public.providers AS p
    JOIN public.nv_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.nv_producers AS np ON np.id = bridge.producer_id
    WHERE p.id = p_provider_id;
  ELSIF p_jurisdiction = 'OH' THEN
    SELECT op.id::text, 'odi_producers',
           public.r5_discovery_class('OH', op.license_types, op.qualifications, NULL),
           'class',
           public.r5_fold_license_numbers(p.license_info, op.license_number)
      INTO source_id, source_table, class_text, evidence, numbers
    FROM public.providers AS p
    JOIN public.odi_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.odi_producers AS op ON op.id = bridge.producer_id
    WHERE p.id = p_provider_id;
  ELSIF p_jurisdiction = 'MS' THEN
    SELECT mp.id::text, 'ms_producers',
           public.r5_discovery_class('MS', mp.license_types, mp.qualifications, NULL),
           CASE
             WHEN public.r5_discovery_class('MS', mp.license_types, mp.qualifications, NULL) = 'unresolved' THEN 'absent'
             ELSE 'class'
           END,
           public.r5_fold_license_numbers(p.license_info, mp.license_number)
      INTO source_id, source_table, class_text, evidence, numbers
    FROM public.providers AS p
    JOIN public.ms_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.ms_producers AS mp ON mp.id = bridge.producer_id
    WHERE p.id = p_provider_id;
  ELSIF p_jurisdiction = 'VT' THEN
    SELECT vp.id::text, 'vt_producers',
           public.r5_discovery_class('VT', vp.license_types, vp.qualifications, NULL),
           CASE
             WHEN public.r5_discovery_class('VT', vp.license_types, vp.qualifications, NULL) = 'unresolved' THEN 'absent'
             ELSE 'class'
           END,
           public.r5_fold_license_numbers(p.license_info, vp.license_number)
      INTO source_id, source_table, class_text, evidence, numbers
    FROM public.providers AS p
    JOIN public.vt_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.vt_producers AS vp ON vp.id = bridge.producer_id
    WHERE p.id = p_provider_id;
  ELSE
    RETURN 'kept_existing';
  END IF;

  IF source_id IS NULL OR class_text IS NULL THEN
    RETURN 'kept_existing';
  END IF;

  INSERT INTO public.provider_discovery_membership (
    provider_id, jurisdiction, discovery_class, classification_evidence,
    license_numbers_folded, source_table, source_record_id, policy_version
  )
  VALUES (
    p_provider_id, p_jurisdiction, class_text, evidence,
    coalesce(numbers, ARRAY[]::text[]), source_table, source_id, 'ins-thunderstorm-001a-r5.2'
  )
  ON CONFLICT (provider_id, jurisdiction) DO UPDATE
  SET discovery_class = EXCLUDED.discovery_class,
      classification_evidence = EXCLUDED.classification_evidence,
      license_numbers_folded = EXCLUDED.license_numbers_folded,
      source_table = EXCLUDED.source_table,
      source_record_id = EXCLUDED.source_record_id,
      policy_version = EXCLUDED.policy_version,
      projected_at = now()
  WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception'
    AND (
      provider_discovery_membership.discovery_class IS DISTINCT FROM EXCLUDED.discovery_class
      OR provider_discovery_membership.classification_evidence IS DISTINCT FROM EXCLUDED.classification_evidence
      OR provider_discovery_membership.license_numbers_folded IS DISTINCT FROM EXCLUDED.license_numbers_folded
      OR provider_discovery_membership.source_table IS DISTINCT FROM EXCLUDED.source_table
      OR provider_discovery_membership.source_record_id IS DISTINCT FROM EXCLUDED.source_record_id
      OR provider_discovery_membership.policy_version IS DISTINCT FROM EXCLUDED.policy_version
    );
  GET DIAGNOSTICS written = ROW_COUNT;
  IF written = 0 THEN
    RETURN 'unchanged';
  END IF;
  RETURN 'upserted';
EXCEPTION WHEN OTHERS THEN
  RETURN 'kept_existing';
END;
$fn$;

CREATE OR REPLACE FUNCTION public.r5_retire_provider_membership(
  p_provider_id uuid,
  p_jurisdiction text
) RETURNS text
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  DELETE FROM public.provider_discovery_membership
  WHERE provider_id = p_provider_id
    AND jurisdiction = p_jurisdiction
    AND source_table IS DISTINCT FROM 'manual_exception';
  RETURN 'retired';
END;
$fn$;

REVOKE ALL ON FUNCTION public.r5_retire_provider_membership(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.r5_retire_provider_membership(uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.r5_retire_provider_membership(uuid, text) FROM authenticated;

REVOKE ALL ON FUNCTION public.r5_refresh_provider_membership(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.r5_refresh_provider_membership(uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.r5_refresh_provider_membership(uuid, text) FROM authenticated;

CREATE OR REPLACE FUNCTION public.r5_refresh_source_row()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  linked uuid;
  jurisdiction text;
  source_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    source_id := OLD.id;
  ELSE
    source_id := NEW.id;
  END IF;

  IF TG_TABLE_NAME = 'dfs_producers' THEN
    jurisdiction := 'FL';
    SELECT provider_id INTO linked FROM public.dfs_provider_promotions WHERE producer_id = source_id;
  ELSIF TG_TABLE_NAME = 'dfs_provider_promotions' THEN
    jurisdiction := 'FL';
    linked := CASE WHEN TG_OP = 'DELETE' THEN OLD.provider_id ELSE NEW.provider_id END;
  ELSIF TG_TABLE_NAME = 'tdi_producers' THEN
    jurisdiction := 'TX';
    SELECT provider_id INTO linked FROM public.tdi_provider_promotions WHERE producer_id = source_id;
  ELSIF TG_TABLE_NAME = 'tdi_provider_promotions' THEN
    jurisdiction := 'TX';
    linked := CASE WHEN TG_OP = 'DELETE' THEN OLD.provider_id ELSE NEW.provider_id END;
  ELSIF TG_TABLE_NAME = 'nv_producers' THEN
    jurisdiction := 'NV';
    SELECT provider_id INTO linked FROM public.nv_provider_promotions WHERE producer_id = source_id;
  ELSIF TG_TABLE_NAME = 'nv_provider_promotions' THEN
    jurisdiction := 'NV';
    linked := CASE WHEN TG_OP = 'DELETE' THEN OLD.provider_id ELSE NEW.provider_id END;
  ELSIF TG_TABLE_NAME = 'odi_producers' THEN
    jurisdiction := 'OH';
    SELECT provider_id INTO linked FROM public.odi_provider_promotions WHERE producer_id = source_id;
  ELSIF TG_TABLE_NAME = 'odi_provider_promotions' THEN
    jurisdiction := 'OH';
    linked := CASE WHEN TG_OP = 'DELETE' THEN OLD.provider_id ELSE NEW.provider_id END;
  ELSIF TG_TABLE_NAME = 'ms_producers' THEN
    jurisdiction := 'MS';
    SELECT provider_id INTO linked FROM public.ms_provider_promotions WHERE producer_id = source_id;
  ELSIF TG_TABLE_NAME = 'ms_provider_promotions' THEN
    jurisdiction := 'MS';
    linked := CASE WHEN TG_OP = 'DELETE' THEN OLD.provider_id ELSE NEW.provider_id END;
  ELSIF TG_TABLE_NAME = 'vt_producers' THEN
    jurisdiction := 'VT';
    SELECT provider_id INTO linked FROM public.vt_provider_promotions WHERE producer_id = source_id;
  ELSIF TG_TABLE_NAME = 'vt_provider_promotions' THEN
    jurisdiction := 'VT';
    linked := CASE WHEN TG_OP = 'DELETE' THEN OLD.provider_id ELSE NEW.provider_id END;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF linked IS NOT NULL THEN
      PERFORM public.r5_retire_provider_membership(linked, jurisdiction);
    END IF;
    RETURN OLD;
  END IF;
  IF linked IS NOT NULL THEN
    PERFORM public.r5_refresh_provider_membership(linked, jurisdiction);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  IF TG_OP = 'DELETE' THEN
    RAISE;
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.r5_refresh_source_row() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.r5_refresh_source_row() FROM anon;
REVOKE ALL ON FUNCTION public.r5_refresh_source_row() FROM authenticated;

DROP TRIGGER IF EXISTS r5_refresh_dfs_producer ON public.dfs_producers;
DROP TRIGGER IF EXISTS r5_refresh_dfs_promotion ON public.dfs_provider_promotions;
DROP TRIGGER IF EXISTS r5_refresh_tdi_producer ON public.tdi_producers;
DROP TRIGGER IF EXISTS r5_refresh_tdi_promotion ON public.tdi_provider_promotions;
DROP TRIGGER IF EXISTS r5_refresh_nv_producer ON public.nv_producers;
DROP TRIGGER IF EXISTS r5_refresh_nv_promotion ON public.nv_provider_promotions;
DROP TRIGGER IF EXISTS r5_refresh_odi_producer ON public.odi_producers;
DROP TRIGGER IF EXISTS r5_refresh_odi_promotion ON public.odi_provider_promotions;
DROP TRIGGER IF EXISTS r5_refresh_ms_producer ON public.ms_producers;
DROP TRIGGER IF EXISTS r5_refresh_ms_promotion ON public.ms_provider_promotions;
DROP TRIGGER IF EXISTS r5_refresh_vt_producer ON public.vt_producers;
DROP TRIGGER IF EXISTS r5_refresh_vt_promotion ON public.vt_provider_promotions;

CREATE TRIGGER r5_refresh_dfs_producer
  AFTER INSERT OR DELETE OR UPDATE OF lines_of_authority, license_number ON public.dfs_producers
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_dfs_promotion
  AFTER INSERT OR DELETE OR UPDATE OF provider_id, producer_id ON public.dfs_provider_promotions
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_tdi_producer
  AFTER INSERT OR DELETE OR UPDATE OF license_types, qualifications, license_number ON public.tdi_producers
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_tdi_promotion
  AFTER INSERT OR DELETE OR UPDATE OF provider_id, producer_id ON public.tdi_provider_promotions
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_nv_producer
  AFTER INSERT OR DELETE OR UPDATE OF license_types, qualifications, firm_license_type, license_number ON public.nv_producers
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_nv_promotion
  AFTER INSERT OR DELETE OR UPDATE OF provider_id, producer_id ON public.nv_provider_promotions
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_odi_producer
  AFTER INSERT OR DELETE OR UPDATE OF license_types, qualifications, license_number ON public.odi_producers
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_odi_promotion
  AFTER INSERT OR DELETE OR UPDATE OF provider_id, producer_id ON public.odi_provider_promotions
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_ms_producer
  AFTER INSERT OR DELETE OR UPDATE OF license_types, qualifications, license_number ON public.ms_producers
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_ms_promotion
  AFTER INSERT OR DELETE OR UPDATE OF provider_id, producer_id ON public.ms_provider_promotions
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_vt_producer
  AFTER INSERT OR DELETE OR UPDATE OF license_types, qualifications, license_number ON public.vt_producers
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_vt_promotion
  AFTER INSERT OR DELETE OR UPDATE OF provider_id, producer_id ON public.vt_provider_promotions
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();

-- Stamp refresh only after backfill, count verification, and access.
UPDATE public.provider_discovery_projection_status
SET refresh_installed_at = now()
WHERE id = 1
  AND policy_version = 'ins-thunderstorm-001a-r5.2'
  AND backfill_completed_at IS NOT NULL
  AND counts_verified_at IS NOT NULL
  AND access_granted_at IS NOT NULL;
