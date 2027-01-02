-- INS-THUNDERSTORM-001A-R5 refresh protection
-- Status: NOT APPLIED. NOT AUTHORIZED.
-- Install after the backfill cursors return 0, 06-verify-counts.sql passes,
-- and 08-access-policy.sql has stamped access.
-- One provider and one jurisdiction are recomputed. This file does not scan
-- the published population and it does not change providers.verified.
-- manual_exception rows are left in place.
-- An unchanged class, source, and license set does not rewrite the row.
-- A missing promotion or source row retires that non-manual membership.
-- Moving a promotion retires the old provider, then refreshes the new one.
-- A producer row with no remaining promotion drops memberships that cite it.
-- An authoritative license_status of inactive, expired, revoked, suspended,
-- or lapsed retires the membership. unknown, blank, and active do not.
-- Setting providers.verified to a value other than true drops non-manual
-- memberships. Setting it back to true refreshes the six jurisdictions.
-- A refresh error is raised to the caller and rolls back the source write.
-- The file stamps refresh_installed_at only. It does not stamp final verification.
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
  license_types text[];
  qualifications text[];
  firm_type text;
  provider_verified boolean;
  license_status text;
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
    SELECT dp.id::text, 'dfs_producers', dp.lines_of_authority, ARRAY[]::text[], NULL::text,
           p.verified, dp.license_status,
           public.r5_fold_license_numbers(p.license_info, dp.license_number)
      INTO source_id, source_table, license_types, qualifications, firm_type,
           provider_verified, license_status, numbers
    FROM public.providers AS p
    JOIN public.dfs_provider_promotions AS dpp ON dpp.provider_id = p.id
    JOIN public.dfs_producers AS dp ON dp.id = dpp.producer_id
    WHERE p.id = p_provider_id;
  ELSIF p_jurisdiction = 'TX' THEN
    SELECT tp.id::text, 'tdi_producers', tp.license_types, tp.qualifications, NULL::text,
           p.verified, tp.license_status,
           public.r5_fold_license_numbers(p.license_info, tp.license_number)
      INTO source_id, source_table, license_types, qualifications, firm_type,
           provider_verified, license_status, numbers
    FROM public.providers AS p
    JOIN public.tdi_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.tdi_producers AS tp ON tp.id = bridge.producer_id
    WHERE p.id = p_provider_id;
  ELSIF p_jurisdiction = 'NV' THEN
    SELECT np.id::text, 'nv_producers', np.license_types, np.qualifications, np.firm_license_type,
           p.verified, np.license_status,
           public.r5_fold_license_numbers(p.license_info, np.license_number)
      INTO source_id, source_table, license_types, qualifications, firm_type,
           provider_verified, license_status, numbers
    FROM public.providers AS p
    JOIN public.nv_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.nv_producers AS np ON np.id = bridge.producer_id
    WHERE p.id = p_provider_id;
  ELSIF p_jurisdiction = 'OH' THEN
    SELECT op.id::text, 'odi_producers', op.license_types, op.qualifications, NULL::text,
           p.verified, op.license_status,
           public.r5_fold_license_numbers(p.license_info, op.license_number)
      INTO source_id, source_table, license_types, qualifications, firm_type,
           provider_verified, license_status, numbers
    FROM public.providers AS p
    JOIN public.odi_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.odi_producers AS op ON op.id = bridge.producer_id
    WHERE p.id = p_provider_id;
  ELSIF p_jurisdiction = 'MS' THEN
    SELECT mp.id::text, 'ms_producers', mp.license_types, mp.qualifications, NULL::text,
           p.verified, mp.license_status,
           public.r5_fold_license_numbers(p.license_info, mp.license_number)
      INTO source_id, source_table, license_types, qualifications, firm_type,
           provider_verified, license_status, numbers
    FROM public.providers AS p
    JOIN public.ms_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.ms_producers AS mp ON mp.id = bridge.producer_id
    WHERE p.id = p_provider_id;
  ELSIF p_jurisdiction = 'VT' THEN
    SELECT vp.id::text, 'vt_producers', vp.license_types, vp.qualifications, NULL::text,
           p.verified, vp.license_status,
           public.r5_fold_license_numbers(p.license_info, vp.license_number)
      INTO source_id, source_table, license_types, qualifications, firm_type,
           provider_verified, license_status, numbers
    FROM public.providers AS p
    JOIN public.vt_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.vt_producers AS vp ON vp.id = bridge.producer_id
    WHERE p.id = p_provider_id;
  ELSE
    RETURN 'kept_existing';
  END IF;

  IF source_id IS NULL OR provider_verified IS NOT TRUE
     OR (
       license_status IS NOT NULL
       AND btrim(license_status) <> ''
       AND lower(license_status) ~ 'inactive|expired|revoked|suspended|lapsed'
     ) THEN
    DELETE FROM public.provider_discovery_membership AS membership
    WHERE membership.provider_id = p_provider_id
      AND membership.jurisdiction = p_jurisdiction
      AND membership.source_table IS DISTINCT FROM 'manual_exception';
    RETURN 'retired';
  END IF;

  class_text := public.r5_discovery_class(
    p_jurisdiction,
    license_types,
    qualifications,
    firm_type
  );
  IF class_text IS NULL THEN
    DELETE FROM public.provider_discovery_membership AS membership
    WHERE membership.provider_id = p_provider_id
      AND membership.jurisdiction = p_jurisdiction
      AND membership.source_table IS DISTINCT FROM 'manual_exception';
    RETURN 'retired';
  END IF;

  IF p_jurisdiction = 'OH'
     AND coalesce(cardinality(license_types), 0) = 0
     AND coalesce(cardinality(qualifications), 0) = 0 THEN
    evidence := 'absent';
  ELSIF class_text = 'unresolved' AND p_jurisdiction = 'FL'
     AND coalesce(cardinality(license_types), 0) > 0 THEN
    evidence := 'loa_only';
  ELSIF class_text = 'unresolved' THEN
    evidence := 'absent';
  ELSE
    evidence := 'class';
  END IF;

  INSERT INTO public.provider_discovery_membership (
    provider_id, jurisdiction, discovery_class, classification_evidence,
    license_numbers_folded, source_table, source_record_id, policy_version
  )
  VALUES (
    p_provider_id, p_jurisdiction, class_text, evidence,
    coalesce(numbers, ARRAY[]::text[]), source_table, source_id, 'ins-thunderstorm-001a-r6'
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
  producer_table text;
  source_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'dfs_producers' OR TG_TABLE_NAME = 'dfs_provider_promotions' THEN
    jurisdiction := 'FL';
    producer_table := 'dfs_producers';
  ELSIF TG_TABLE_NAME = 'tdi_producers' OR TG_TABLE_NAME = 'tdi_provider_promotions' THEN
    jurisdiction := 'TX';
    producer_table := 'tdi_producers';
  ELSIF TG_TABLE_NAME = 'nv_producers' OR TG_TABLE_NAME = 'nv_provider_promotions' THEN
    jurisdiction := 'NV';
    producer_table := 'nv_producers';
  ELSIF TG_TABLE_NAME = 'odi_producers' OR TG_TABLE_NAME = 'odi_provider_promotions' THEN
    jurisdiction := 'OH';
    producer_table := 'odi_producers';
  ELSIF TG_TABLE_NAME = 'ms_producers' OR TG_TABLE_NAME = 'ms_provider_promotions' THEN
    jurisdiction := 'MS';
    producer_table := 'ms_producers';
  ELSIF TG_TABLE_NAME = 'vt_producers' OR TG_TABLE_NAME = 'vt_provider_promotions' THEN
    jurisdiction := 'VT';
    producer_table := 'vt_producers';
  ELSIF TG_OP = 'DELETE' THEN
    RETURN OLD;
  ELSE
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME LIKE '%promotions' THEN
    IF TG_OP = 'DELETE' THEN
      IF OLD.provider_id IS NOT NULL THEN
        PERFORM public.r5_retire_provider_membership(OLD.provider_id, jurisdiction);
      END IF;
      RETURN OLD;
    END IF;
    IF TG_OP = 'UPDATE'
       AND OLD.provider_id IS DISTINCT FROM NEW.provider_id
       AND OLD.provider_id IS NOT NULL THEN
      PERFORM public.r5_retire_provider_membership(OLD.provider_id, jurisdiction);
    END IF;
    IF NEW.provider_id IS NOT NULL THEN
      PERFORM public.r5_refresh_provider_membership(NEW.provider_id, jurisdiction);
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    source_id := OLD.id;
  ELSE
    source_id := NEW.id;
  END IF;

  IF jurisdiction = 'FL' THEN
    SELECT provider_id INTO linked FROM public.dfs_provider_promotions WHERE producer_id = source_id;
  ELSIF jurisdiction = 'TX' THEN
    SELECT provider_id INTO linked FROM public.tdi_provider_promotions WHERE producer_id = source_id;
  ELSIF jurisdiction = 'NV' THEN
    SELECT provider_id INTO linked FROM public.nv_provider_promotions WHERE producer_id = source_id;
  ELSIF jurisdiction = 'OH' THEN
    SELECT provider_id INTO linked FROM public.odi_provider_promotions WHERE producer_id = source_id;
  ELSIF jurisdiction = 'MS' THEN
    SELECT provider_id INTO linked FROM public.ms_provider_promotions WHERE producer_id = source_id;
  ELSIF jurisdiction = 'VT' THEN
    SELECT provider_id INTO linked FROM public.vt_provider_promotions WHERE producer_id = source_id;
  END IF;

  IF TG_OP = 'DELETE' OR linked IS NULL THEN
    DELETE FROM public.provider_discovery_membership
    WHERE source_record_id = source_id::text
      AND source_table = producer_table
      AND source_table IS DISTINCT FROM 'manual_exception';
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
END;
$fn$;

REVOKE ALL ON FUNCTION public.r5_refresh_source_row() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.r5_refresh_source_row() FROM anon;
REVOKE ALL ON FUNCTION public.r5_refresh_source_row() FROM authenticated;

CREATE OR REPLACE FUNCTION public.r5_refresh_provider_verified()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF NEW.verified IS NOT TRUE THEN
    DELETE FROM public.provider_discovery_membership
    WHERE provider_id = NEW.id
      AND source_table IS DISTINCT FROM 'manual_exception';
    RETURN NEW;
  END IF;
  PERFORM public.r5_refresh_provider_membership(NEW.id, 'FL');
  PERFORM public.r5_refresh_provider_membership(NEW.id, 'TX');
  PERFORM public.r5_refresh_provider_membership(NEW.id, 'NV');
  PERFORM public.r5_refresh_provider_membership(NEW.id, 'OH');
  PERFORM public.r5_refresh_provider_membership(NEW.id, 'MS');
  PERFORM public.r5_refresh_provider_membership(NEW.id, 'VT');
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.r5_refresh_provider_verified() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.r5_refresh_provider_verified() FROM anon;
REVOKE ALL ON FUNCTION public.r5_refresh_provider_verified() FROM authenticated;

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
DROP TRIGGER IF EXISTS r5_refresh_provider_verified ON public.providers;

CREATE TRIGGER r5_refresh_dfs_producer
  AFTER INSERT OR DELETE OR UPDATE OF lines_of_authority, license_number, license_status ON public.dfs_producers
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_dfs_promotion
  AFTER INSERT OR DELETE OR UPDATE OF provider_id, producer_id ON public.dfs_provider_promotions
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_tdi_producer
  AFTER INSERT OR DELETE OR UPDATE OF license_types, qualifications, license_number, license_status ON public.tdi_producers
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_tdi_promotion
  AFTER INSERT OR DELETE OR UPDATE OF provider_id, producer_id ON public.tdi_provider_promotions
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_nv_producer
  AFTER INSERT OR DELETE OR UPDATE OF license_types, qualifications, firm_license_type, license_number, license_status ON public.nv_producers
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_nv_promotion
  AFTER INSERT OR DELETE OR UPDATE OF provider_id, producer_id ON public.nv_provider_promotions
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_odi_producer
  AFTER INSERT OR DELETE OR UPDATE OF license_types, qualifications, license_number, license_status ON public.odi_producers
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_odi_promotion
  AFTER INSERT OR DELETE OR UPDATE OF provider_id, producer_id ON public.odi_provider_promotions
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_ms_producer
  AFTER INSERT OR DELETE OR UPDATE OF license_types, qualifications, license_number, license_status ON public.ms_producers
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_ms_promotion
  AFTER INSERT OR DELETE OR UPDATE OF provider_id, producer_id ON public.ms_provider_promotions
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_vt_producer
  AFTER INSERT OR DELETE OR UPDATE OF license_types, qualifications, license_number, license_status ON public.vt_producers
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_vt_promotion
  AFTER INSERT OR DELETE OR UPDATE OF provider_id, producer_id ON public.vt_provider_promotions
  FOR EACH ROW EXECUTE FUNCTION public.r5_refresh_source_row();
CREATE TRIGGER r5_refresh_provider_verified
  AFTER UPDATE OF verified ON public.providers
  FOR EACH ROW
  WHEN (OLD.verified IS DISTINCT FROM NEW.verified)
  EXECUTE FUNCTION public.r5_refresh_provider_verified();

-- Stamp refresh only after backfill, count verification, and access.
-- Final verification is a later file. This stamp does not authorize activation.
UPDATE public.provider_discovery_projection_status
SET refresh_installed_at = now()
WHERE id = 1
  AND policy_version = 'ins-thunderstorm-001a-r6'
  AND backfill_completed_at IS NOT NULL
  AND counts_verified_at IS NOT NULL
  AND access_granted_at IS NOT NULL;
