-- NOT APPLIED
-- INS-THUNDERSTORM-001A discovery class read model: FORWARD.
-- Draft for Supabase Security review. Do not run against production or any
-- hosted database without a separate approval. Not a migration file on purpose.
--
-- Run as postgres, in one piece, after the preflight file reproduces the
-- approved counts. Everything is one transaction: any failed check leaves the
-- database exactly as it was, and no reader ever sees an empty class table.
--
-- Creates
--   public.provider_discovery_class     the only API-visible object: provider_id, class, state
--   discovery_private (schema)          no USAGE for anon, authenticated, service_role, PUBLIC
--     license_class_map                 license type -> role, same rows as
--                                       lib/national/classification/discovery-class-map.ts
--     reviewed_listing                  reviewed records that have no promotion row
--     provider_class_source (view)      class with its source table and source row id
--     refresh_provider_discovery_class  owner-only refresh, SECURITY INVOKER
--
-- Does not update, rewrite, or add a column to providers or any source table.
-- Adding the foreign key takes a brief SHARE ROW EXCLUSIVE lock on providers:
-- reads continue, writes wait until this transaction ends.

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SET LOCAL search_path = '';

DO $$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'run as postgres so the new objects have the expected owner (current_user=%)', current_user;
  END IF;
END
$$;

CREATE SCHEMA discovery_private;
COMMENT ON SCHEMA discovery_private IS
  'INS-THUNDERSTORM-001A. Owner only. Never add to the PostgREST exposed schemas.';
REVOKE ALL ON SCHEMA discovery_private FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- License type mapping. A token that is not listed is HELD. Whole-token match.
-- ---------------------------------------------------------------------------
CREATE TABLE discovery_private.license_class_map (
  state text NOT NULL,
  kind  text NOT NULL CHECK (kind IN ('type', 'line')),
  token text NOT NULL,
  role  text NOT NULL CHECK (role IN ('agency', 'agency_if_core', 'title', 'excluded', 'core')),
  PRIMARY KEY (state, kind, token)
);

INSERT INTO discovery_private.license_class_map (state, kind, token, role) VALUES
-- MAP ROWS BEGIN
  ('FL', 'type', 'AGENCY LICENSE', 'agency'),
  ('FL', 'type', 'TITLE INS AGENCY - CORP OR FIRM', 'title'),
  ('FL', 'type', 'NONRESIDENT TITLE AGENCY', 'title'),
  ('FL', 'type', 'NON-RESIDENT TITLE AGENCY', 'title'),
  ('FL', 'type', 'SERVICE WARRANTY', 'excluded'),
  ('FL', 'type', 'AUTOMOBILE WARRANTY', 'excluded'),
  ('FL', 'type', 'HOME WARRANTY', 'excluded'),
  ('FL', 'type', 'PUBLIC ADJUSTING FIRM', 'excluded'),
  ('FL', 'type', 'INDEPENDENT ADJUSTING FIRM', 'excluded'),
  ('FL', 'type', 'MANAGING GENERAL AGENT', 'excluded'),
  ('FL', 'type', 'REINSURANCE INTERMEDIARY BROKER', 'excluded'),
  ('FL', 'type', 'REINSURANCE INTERMEDIARY MANAGER', 'excluded'),
  ('FL', 'type', 'BAIL BOND AGENCY LICENSE', 'excluded'),
  ('FL', 'type', 'PORTABLE ELECTRONICS OR EYEWEAR - AGENT', 'excluded'),
  ('FL', 'type', 'NON-RES PORTABLE ELECTRONICS OR EYEWEAR - AGENT', 'excluded'),
  ('FL', 'type', 'PORTABLE ELECTRONICS OR EYEWEAR LEAD - AGENT', 'excluded'),
  ('FL', 'type', 'NON-RES PORTABLE ELECTRONICS OR EYEWEAR LEAD-AGENT', 'excluded'),
  ('FL', 'type', 'IN-TRANSIT & STORAGE PERS PROP', 'excluded'),
  ('FL', 'type', 'CREDIT', 'excluded'),
  ('FL', 'type', 'NONRESIDENT CREDIT INSURANCE AGENT', 'excluded'),
  ('FL', 'type', 'RESIDENT TRAVEL INSURANCE', 'excluded'),
  ('FL', 'type', 'NON-RESIDENT TRAVEL INSURANCE', 'excluded'),
  ('FL', 'type', 'RESIDENT MOTOR VEHICLE RENTAL', 'excluded'),
  ('FL', 'type', 'NON RESIDENT MOTOR VEHICLE RENTAL', 'excluded'),
  ('TX', 'type', 'GENERAL LINES AGENCY', 'agency'),
  ('TX', 'type', 'LIFE AGENCY', 'agency'),
  ('TX', 'type', 'PERS LINES PROP AND CAS AGENCY', 'agency'),
  ('TX', 'type', 'COUNTY MUTUAL AGENCY', 'agency'),
  ('TX', 'type', 'TITLE AGENCY', 'title'),
  ('TX', 'type', 'TITLE DIRECT OPERATIONS', 'title'),
  ('TX', 'type', 'SURPLUS LINES AGENCY', 'excluded'),
  ('TX', 'type', 'MANAGING GENERAL AGENCY', 'excluded'),
  ('TX', 'type', 'SPECIALTY INSURANCE AGENCY', 'excluded'),
  ('TX', 'type', 'REINSURANCE BROKER', 'excluded'),
  ('TX', 'type', 'REINSURANCE MANAGER', 'excluded'),
  ('TX', 'type', 'RISK MANAGER AGENCY', 'excluded'),
  ('TX', 'type', 'LIFE STLMNT BROKER', 'excluded'),
  ('TX', 'type', 'LIFE STLMNT PROVIDER', 'excluded'),
  ('TX', 'type', 'LIFE STLMNT LE ESTIMATOR', 'excluded'),
  ('TX', 'type', 'LIMITED LINES AGENCY', 'excluded'),
  ('TX', 'type', 'PRE-NEED AGENCY', 'excluded'),
  ('TX', 'type', 'ADJUSTER', 'excluded'),
  ('TX', 'type', 'PUBLIC INSURANCE ADJUSTER', 'excluded'),
  ('TX', 'type', 'LI AGY NOT EXCEEDING $25,000', 'excluded'),
  ('TX', 'type', 'DISCOUNT HTHCARE PRGM OPER REG', 'excluded'),
  ('OH', 'type', 'MAJOR LINES', 'agency'),
  ('OH', 'type', 'TITLE', 'title'),
  ('OH', 'type', 'TITLE INSURANCE', 'title'),
  ('OH', 'type', 'TITLE INSURANCE MARKETING REP', 'title'),
  ('OH', 'type', 'LIMITED LINES', 'excluded'),
  ('OH', 'type', 'LIMITED LINES PORTABLE ELECTRONICS', 'excluded'),
  ('OH', 'type', 'LIMITED LINES SELF-SERVICE STORAGE', 'excluded'),
  ('OH', 'type', 'MANAGING GENERAL AGENT', 'excluded'),
  ('OH', 'type', 'SURPLUS LINES', 'excluded'),
  ('OH', 'type', 'SURETY BAIL BOND', 'excluded'),
  ('OH', 'type', 'NAVIGATOR', 'excluded'),
  ('NV', 'type', 'RESIDENT PRODUCER FIRM', 'agency'),
  ('NV', 'type', 'NON-RESIDENT PRODUCER FIRM', 'agency_if_core'),
  ('NV', 'type', 'RESIDENT TITLE AGENCY', 'title'),
  ('NV', 'type', 'NON-RESIDENT TITLE AGENCY', 'title'),
  ('NV', 'type', 'NON-RESIDENT TITLE PLANT', 'title'),
  ('NV', 'type', 'RESIDENT SURPLUS LINES BROKER', 'excluded'),
  ('NV', 'type', 'NON-RESIDENT SURPLUS LINES BROKER', 'excluded'),
  ('NV', 'type', 'RESIDENT MANAGING GENERAL AGENCY', 'excluded'),
  ('NV', 'type', 'NON-RESIDENT MANAGING GENERAL AGENCY', 'excluded'),
  ('NV', 'type', 'RESIDENT INSURANCE CONSULTANT', 'excluded'),
  ('NV', 'type', 'NON-RESIDENT REINSURANCE INTERMEDIARY BROKER', 'excluded'),
  ('NV', 'type', 'RESIDENT REINSURANCE INTERMEDIARY BROKER', 'excluded'),
  ('NV', 'type', 'NON-RESIDENT REINSURANCE INTERMEDIARY MANAGER', 'excluded'),
  ('NV', 'type', 'RESIDENT REINSURANCE INTERMEDIARY MANAGER', 'excluded'),
  ('NV', 'type', 'NON-RESIDENT PROVIDER OF VIATICAL SETTLEMENTS', 'excluded'),
  ('NV', 'type', 'RESIDENT PROVIDER OF VIATICAL SETTLEMENTS', 'excluded'),
  ('NV', 'type', 'NON-RESIDENT BROKER OF VIATICAL SETTLEMENTS', 'excluded'),
  ('NV', 'type', 'INDEPENDENT ADJUSTER', 'excluded'),
  ('NV', 'type', 'PUBLIC ADJUSTER', 'excluded'),
  ('NV', 'line', 'CASUALTY', 'core'),
  ('NV', 'line', 'PROPERTY', 'core'),
  ('NV', 'line', 'PROPERTY AND CASUALTY', 'core'),
  ('NV', 'line', 'PROPERTY & CASUALTY', 'core'),
  ('NV', 'line', 'LIFE', 'core'),
  ('NV', 'line', 'ACCIDENT & HEALTH', 'core'),
  ('NV', 'line', 'ACCIDENT AND HEALTH', 'core'),
  ('NV', 'line', 'ACCIDENT & HEALTH OR SICKNESS', 'core'),
  ('NV', 'line', 'ACCIDENT AND HEALTH OR SICKNESS', 'core'),
  ('NV', 'line', 'PERSONAL LINES', 'core'),
  ('NV', 'line', 'VARIABLE LIFE', 'core');
-- MAP ROWS END

-- ---------------------------------------------------------------------------
-- Reviewed records without a promotion row. The license evidence on the public
-- row must still match, otherwise the record falls back to HELD.
-- ---------------------------------------------------------------------------
CREATE TABLE discovery_private.reviewed_listing (
  slug           text NOT NULL,
  state          text NOT NULL CHECK (state ~ '^[A-Z]{2}$'),
  license_number text NOT NULL,
  class          text NOT NULL CHECK (class IN ('agency', 'title')),
  reason         text NOT NULL,
  PRIMARY KEY (slug, state)
);

INSERT INTO discovery_private.reviewed_listing (slug, state, license_number, class, reason) VALUES
  ('opero-labs-inc-6020106', 'TX', '3562061', 'agency',
   'Manual record. General Lines Agency (P&C) on the published Texas license entry.');

-- ---------------------------------------------------------------------------
-- One row per verified provider, with provenance. Owner only.
-- source_record_id is the id of the *_producers row named in source_table. For
-- Florida that is dfs_producers.id, never a dfs_license_raw id.
-- ---------------------------------------------------------------------------
CREATE VIEW discovery_private.provider_class_source
WITH (security_invoker = true) AS
WITH source_rows AS (
  SELECT 'FL'::text AS state, 'dfs_producers'::text AS source_table, s.id AS source_record_id,
         l.provider_id, s.lines_of_authority AS types, '{}'::text[] AS lines
  FROM public.dfs_provider_promotions l JOIN public.dfs_producers s ON s.id = l.producer_id
  UNION ALL
  SELECT 'TX', 'tdi_producers', s.id, l.provider_id, s.license_types, '{}'::text[]
  FROM public.tdi_provider_promotions l JOIN public.tdi_producers s ON s.id = l.producer_id
  UNION ALL
  SELECT 'OH', 'odi_producers', s.id, l.provider_id, s.license_types, '{}'::text[]
  FROM public.odi_provider_promotions l JOIN public.odi_producers s ON s.id = l.producer_id
  UNION ALL
  -- qualifications[1] repeats the firm license type. It is not a line.
  SELECT 'NV', 'nv_producers', s.id, l.provider_id, ARRAY[s.firm_license_type], s.qualifications[2:]
  FROM public.nv_provider_promotions l JOIN public.nv_producers s ON s.id = l.producer_id
  UNION ALL
  SELECT 'MS', 'ms_producers', s.id, l.provider_id, '{}'::text[], '{}'::text[]
  FROM public.ms_provider_promotions l JOIN public.ms_producers s ON s.id = l.producer_id
  UNION ALL
  SELECT 'VT', 'vt_producers', s.id, l.provider_id, '{}'::text[], '{}'::text[]
  FROM public.vt_provider_promotions l JOIN public.vt_producers s ON s.id = l.producer_id
),
tokens AS (
  SELECT r.source_table, r.source_record_id, r.state, v.kind,
         upper(btrim(regexp_replace(normalize(part.piece, NFKC), '\s+', ' ', 'g'))) AS token
  FROM source_rows r
  CROSS JOIN LATERAL (VALUES ('type'::text, r.types), ('line'::text, r.lines)) AS v(kind, vals)
  CROSS JOIN LATERAL unnest(v.vals) AS u(raw)
  CROSS JOIN LATERAL regexp_split_to_table(u.raw, ';') AS part(piece)
),
roles AS (
  SELECT t.source_table, t.source_record_id,
         bool_or(t.kind = 'type' AND m.role = 'agency')         AS has_agency,
         bool_or(t.kind = 'type' AND m.role = 'agency_if_core') AS has_conditional,
         bool_or(t.kind = 'line' AND m.role = 'core')           AS has_core,
         bool_or(t.kind = 'type' AND m.role = 'title')          AS has_title,
         bool_or(t.kind = 'type' AND m.role IS NULL)            AS has_unknown,
         bool_or(t.kind = 'type')                               AS has_type
  FROM tokens t
  LEFT JOIN discovery_private.license_class_map m
    ON m.state = t.state AND m.kind = t.kind AND m.token = t.token
  WHERE t.token <> ''
  GROUP BY t.source_table, t.source_record_id
),
candidates AS (
  SELECT r.provider_id, r.state, r.source_table, r.source_record_id,
         CASE
           WHEN r.state IN ('MS', 'VT')                                 THEN 'neutral'
           WHEN coalesce(x.has_agency, false)                           THEN 'agency'
           WHEN coalesce(x.has_conditional, false)
                AND coalesce(x.has_core, false)                         THEN 'agency'
           WHEN coalesce(x.has_conditional, false)                      THEN 'held'
           WHEN coalesce(x.has_title, false)                            THEN 'title'
           WHEN NOT coalesce(x.has_type, false)
                OR coalesce(x.has_unknown, false)                       THEN 'held'
           ELSE 'excluded'
         END AS class
  FROM source_rows r
  LEFT JOIN roles x
    ON x.source_table = r.source_table AND x.source_record_id = r.source_record_id
  UNION ALL
  SELECT p.id, e.state, 'reviewed_listing', NULL::uuid, e.class
  FROM discovery_private.reviewed_listing e
  JOIN public.providers p
    ON p.slug = e.slug
   AND p.license_info @> jsonb_build_object('licenses', jsonb_build_array(
         jsonb_build_object('state', e.state, 'license_number', e.license_number)))
),
ranked AS (
  SELECT c.*,
         row_number() OVER (
           PARTITION BY c.provider_id
           ORDER BY array_position(ARRAY['agency', 'title', 'neutral', 'held', 'excluded'], c.class),
                    c.state, c.source_table, c.source_record_id
         ) AS pick,
         count(*) OVER (PARTITION BY c.provider_id) AS source_count
  FROM candidates c
)
SELECT p.id AS provider_id,
       coalesce(k.class, 'held') AS class,
       CASE
         WHEN k.state IS NOT NULL               THEN k.state
         WHEN p.states_licensed[1] ~ '^[A-Z]{2}$' THEN p.states_licensed[1]
         ELSE 'XX'
       END AS state,
       coalesce(k.source_table, 'none') AS source_table,
       k.source_record_id,
       coalesce(k.source_count, 0) AS source_count
FROM public.providers p
LEFT JOIN ranked k ON k.provider_id = p.id AND k.pick = 1
WHERE p.verified;

-- ---------------------------------------------------------------------------
-- Public read model. Three columns, one row per verified provider.
-- ---------------------------------------------------------------------------
CREATE TABLE public.provider_discovery_class (
  provider_id uuid NOT NULL,
  class       text NOT NULL,
  state       text NOT NULL,
  CONSTRAINT provider_discovery_class_pkey PRIMARY KEY (provider_id),
  CONSTRAINT provider_discovery_class_class_check
    CHECK (class IN ('agency', 'title', 'neutral', 'excluded', 'held')),
  CONSTRAINT provider_discovery_class_state_check CHECK (state ~ '^[A-Z]{2}$')
);
COMMENT ON TABLE public.provider_discovery_class IS
  'INS-THUNDERSTORM-001A. Derived. Written only by discovery_private.refresh_provider_discovery_class.';

ALTER TABLE public.provider_discovery_class ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.provider_discovery_class FROM PUBLIC, anon, authenticated, service_role;

CREATE POLICY provider_discovery_class_read ON public.provider_discovery_class
  FOR SELECT TO anon, authenticated, service_role USING (true);

REVOKE ALL ON ALL TABLES IN SCHEMA discovery_private FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Refresh. Writes only rows that changed, in one statement and one snapshot.
-- p_expected_agency: when given, any other agency total rolls back.
-- p_max_drop: refuses a refresh that would remove more than this share of
--   the agencies now listed, so an interrupted import cannot empty the site.
-- ---------------------------------------------------------------------------
CREATE FUNCTION discovery_private.refresh_provider_discovery_class(
  p_expected_agency integer DEFAULT NULL,
  p_max_drop numeric DEFAULT 0.02
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_before  integer;
  v_after   integer;
  v_rows    integer;
  v_removed integer;
  v_written integer;
  v_multi   integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('discovery_private.refresh_provider_discovery_class', 0));
  SELECT count(*) INTO v_before FROM public.provider_discovery_class WHERE class = 'agency';

  WITH desired AS MATERIALIZED (
    SELECT provider_id, class, state, source_count FROM discovery_private.provider_class_source
  ), removed AS (
    DELETE FROM public.provider_discovery_class t
    WHERE NOT EXISTS (SELECT 1 FROM desired d WHERE d.provider_id = t.provider_id)
    RETURNING 1
  ), written AS (
    INSERT INTO public.provider_discovery_class AS t (provider_id, class, state)
    SELECT d.provider_id, d.class, d.state FROM desired d
    ON CONFLICT (provider_id) DO UPDATE SET class = EXCLUDED.class, state = EXCLUDED.state
    WHERE (t.class, t.state) IS DISTINCT FROM (EXCLUDED.class, EXCLUDED.state)
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM desired),
         (SELECT count(*) FROM desired WHERE class = 'agency'),
         (SELECT count(*) FROM desired WHERE source_count > 1),
         (SELECT count(*) FROM removed),
         (SELECT count(*) FROM written)
  INTO v_rows, v_after, v_multi, v_removed, v_written;

  IF v_after = 0 THEN
    RAISE EXCEPTION 'discovery class refresh refused: no agency rows';
  END IF;
  IF p_expected_agency IS NOT NULL AND v_after <> p_expected_agency THEN
    RAISE EXCEPTION 'discovery class refresh refused: % agency rows, expected %', v_after, p_expected_agency;
  END IF;
  IF v_before > 0 AND v_after < v_before * (1 - p_max_drop) THEN
    RAISE EXCEPTION 'discovery class refresh refused: agency rows would fall from % to %', v_before, v_after;
  END IF;

  RETURN jsonb_build_object(
    'rows', v_rows, 'agency_before', v_before, 'agency_after', v_after,
    'rows_written', v_written, 'rows_removed', v_removed,
    'providers_with_two_or_more_sources', v_multi);
END
$fn$;
REVOKE ALL ON FUNCTION discovery_private.refresh_provider_discovery_class(integer, numeric)
  FROM PUBLIC, anon, authenticated, service_role;

-- Approved agency total, 2027-01-01. If a later import changed it, rerun the
-- preflight, have the new total approved, and edit this number.
SELECT discovery_private.refresh_provider_discovery_class(p_expected_agency => 120851);

CREATE INDEX provider_discovery_class_state_class_idx
  ON public.provider_discovery_class (state, class, provider_id);

-- Last, so the providers lock is held only for validation and the checks below.
ALTER TABLE public.provider_discovery_class
  ADD CONSTRAINT provider_discovery_class_provider_id_fkey
  FOREIGN KEY (provider_id) REFERENCES public.providers (id) ON DELETE CASCADE;

GRANT SELECT ON TABLE public.provider_discovery_class TO anon, authenticated, service_role;

DO $$
DECLARE
  r text;
  p text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF NOT has_table_privilege(r, 'public.provider_discovery_class', 'SELECT') THEN
      RAISE EXCEPTION 'grant check: % cannot read the class table', r;
    END IF;
    FOREACH p IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
      IF has_table_privilege(r, 'public.provider_discovery_class', p) THEN
        RAISE EXCEPTION 'grant check: % has % on the class table', r, p;
      END IF;
    END LOOP;
    IF has_schema_privilege(r, 'discovery_private', 'USAGE')
       OR has_table_privilege(r, 'discovery_private.provider_class_source', 'SELECT')
       OR has_table_privilege(r, 'discovery_private.license_class_map', 'SELECT')
       OR has_table_privilege(r, 'discovery_private.reviewed_listing', 'SELECT')
       OR has_function_privilege(r, 'discovery_private.refresh_provider_discovery_class(integer, numeric)', 'EXECUTE')
    THEN
      RAISE EXCEPTION 'grant check: % can reach discovery_private', r;
    END IF;
  END LOOP;
END
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- After COMMIT, outside a transaction:
--   ANALYZE public.provider_discovery_class;
