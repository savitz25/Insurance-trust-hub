-- INS-THUNDERSTORM-001A-R5 forward DDL
-- Status: NOT APPLIED. NOT AUTHORIZED. Do not run this file from the candidate.
-- Grain is provider_id plus jurisdiction. This file does not add providers.discovery_class.
-- Required privilege: table owner, or a role with CREATE on schema public.
-- Expected lock: ACCESS EXCLUSIVE on the new table, and a brief lock on public.providers
-- while the foreign key is recorded. providers is not rewritten.
-- On SQLSTATE 55P03, stop. Do not raise lock_timeout.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.
-- RLS is enabled and forced. No policy is created. GRANT to anon or authenticated
-- is the later app switch, not this file. A denied read fails open in the app.

SET lock_timeout = '3s';
SET statement_timeout = '15s';

CREATE OR REPLACE FUNCTION public.r5_discovery_class(
  p_jurisdiction text,
  p_license_types text[],
  p_qualifications text[],
  p_firm_license_type text
) RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  jurisdiction text := upper(btrim(coalesce(p_jurisdiction, '')));
  raw text;
  part text;
  norm text;
  core text;
  tokens text[] := ARRAY[]::text[];
  quals text[] := ARRAY[]::text[];
  license_tokens text[] := ARRAY[]::text[];
  products text[] := ARRAY[]::text[];
  seen text[] := ARRAY[]::text[];
  has_agency boolean := false;
  has_title boolean := false;
  has_excluded boolean := false;
  has_unknown boolean := false;
  resident_firm boolean := false;
  nonresident_firm boolean := false;
BEGIN
  FOREACH raw IN ARRAY coalesce(p_license_types, ARRAY[]::text[]) LOOP
    FOREACH part IN ARRAY regexp_split_to_array(coalesce(raw, ''), ';') LOOP
      norm := upper(regexp_replace(btrim(replace(normalize(coalesce(part, ''), NFKC), chr(160), ' ')), '\s+', ' ', 'g'));
      IF norm <> '' AND NOT norm = ANY (tokens) THEN
        tokens := tokens || norm;
      END IF;
    END LOOP;
  END LOOP;

  FOREACH raw IN ARRAY coalesce(p_qualifications, ARRAY[]::text[]) LOOP
    FOREACH part IN ARRAY regexp_split_to_array(coalesce(raw, ''), ';') LOOP
      norm := upper(regexp_replace(btrim(replace(normalize(coalesce(part, ''), NFKC), chr(160), ' ')), '\s+', ' ', 'g'));
      IF norm <> '' AND NOT norm = ANY (quals) THEN
        quals := quals || norm;
      END IF;
    END LOOP;
  END LOOP;

  IF jurisdiction = 'NV' THEN
    IF cardinality(tokens) > 0 THEN
      license_tokens := tokens;
    ELSIF cardinality(quals) > 0 THEN
      license_tokens := ARRAY[quals[1]];
    ELSE
      norm := upper(regexp_replace(btrim(replace(normalize(coalesce(p_firm_license_type, ''), NFKC), chr(160), ' ')), '\s+', ' ', 'g'));
      IF norm <> '' THEN
        license_tokens := ARRAY[norm];
      END IF;
    END IF;

    IF cardinality(license_tokens) = 0 AND cardinality(quals) = 0 THEN
      RETURN 'unresolved';
    END IF;

    IF 'RESIDENT TITLE AGENCY' = ANY (license_tokens)
       OR 'NON-RESIDENT TITLE AGENCY' = ANY (license_tokens) THEN
      RETURN 'title';
    END IF;

    FOREACH norm IN ARRAY license_tokens LOOP
      IF norm LIKE '%PRODUCER FIRM%'
         AND norm NOT LIKE '%NON-RESIDENT%'
         AND norm NOT LIKE '%NONRESIDENT%'
         AND norm NOT LIKE 'NON RESIDENT%'
         AND (norm = 'RESIDENT PRODUCER FIRM' OR norm LIKE 'RESIDENT %') THEN
        resident_firm := true;
      ELSIF norm LIKE '%PRODUCER FIRM%'
            AND (
              norm LIKE '%NON-RESIDENT%'
              OR norm LIKE '%NONRESIDENT%'
              OR norm LIKE 'NON RESIDENT%'
            ) THEN
        nonresident_firm := true;
      END IF;
    END LOOP;
    IF resident_firm THEN
      RETURN 'agency';
    END IF;

    FOREACH norm IN ARRAY license_tokens LOOP
      IF norm = 'NON-RESIDENT TITLE PLANT'
         OR norm LIKE '%TITLE PLANT%'
         OR norm LIKE '%SURPLUS%'
         OR norm LIKE '%MANAGING GENERAL%'
         OR norm LIKE '%REINSURANCE%'
         OR norm LIKE '%ADJUSTER%'
         OR norm LIKE '%THIRD PARTY ADMINISTRATOR%'
         OR norm LIKE '%SERVICE CONTRACT%'
         OR norm LIKE '%BAIL%'
         OR norm LIKE '%MOTOR CLUB%'
         OR norm LIKE '%FUNERAL%'
         OR norm LIKE '%CEMETERY%'
         OR norm LIKE '%UTILIZATION REVIEW%'
         OR norm LIKE '%DAMAGE APPRAISER%'
         OR norm LIKE '%EXTERNAL REVIEW%'
         OR norm LIKE '%VIATICAL%'
         OR norm LIKE '%INSURANCE CONSULTANT%'
         OR norm IN (
           'RESIDENT INSURANCE CONSULTANT',
           'NON-RESIDENT PROVIDER OF VIATICAL SETTLEMENTS',
           'RESIDENT PROVIDER OF VIATICAL SETTLEMENTS',
           'NON-RESIDENT BROKER OF VIATICAL SETTLEMENTS',
           'RESIDENT MOTOR VEHICLE DAMAGE APPRAISER',
           'NON RESIDENT MOTOR VEHICLE DAMAGE APPRAISER',
           'NON-RESIDENT MOTOR VEHICLE DAMAGE APPRAISER',
           'EXTERNAL REVIEW ORGANIZATION',
           'RESIDENT THIRD PARTY ADMINISTRATOR',
           'NON-RESIDENT THIRD PARTY ADMINISTRATOR',
           'UTILIZATION REVIEW',
           'SERVICE CONTRACT PROVIDER',
           'RESIDENT BAIL AGENCY',
           'NON-RESIDENT GENERAL AGENCY FOR BAIL',
           'RESIDENT MOTOR CLUB AGENCY',
           'NON-RESIDENT MOTOR CLUB AGENCY',
           'RESIDENT FUNERAL SELLER',
           'NON-RESIDENT FUNERAL SELLER',
           'RESIDENT CEMETERY SELLER'
         ) THEN
        RETURN 'excluded';
      END IF;
    END LOOP;

    IF cardinality(tokens) = 0 THEN
      IF cardinality(quals) > 1 THEN
        products := quals[2:cardinality(quals)];
      END IF;
    ELSE
      FOREACH norm IN ARRAY quals LOOP
        IF NOT norm = ANY (license_tokens) THEN
          products := products || norm;
        END IF;
      END LOOP;
    END IF;

    IF nonresident_firm THEN
      FOREACH norm IN ARRAY products LOOP
        IF norm IN (
          'CASUALTY', 'PROPERTY', 'PROPERTY AND CASUALTY', 'PROPERTY & CASUALTY', 'LIFE', 'HEALTH',
          'ACCIDENT & HEALTH', 'ACCIDENT AND HEALTH', 'ACCIDENT & HEALTH OR SICKNESS',
          'ACCIDENT AND HEALTH OR SICKNESS', 'PERSONAL LINES', 'VARIABLE LIFE', 'VARIABLE ANNUITIES',
          'VAR. ANNUITIES/VAR. LIFE', 'VAR. ANNUITIES / VAR. LIFE', 'VAR. ANNUITIES', 'VAR. LIFE',
          'VAR ANNUITIES/VAR LIFE'
        ) THEN
          RETURN 'agency';
        END IF;
      END LOOP;
      FOREACH norm IN ARRAY products LOOP
        IF norm LIKE 'LIMITED LINES%' OR norm IN (
          'LIMITED LINES', 'CREDIT', 'TRAVEL', 'CAR RENTAL', 'PORTABLE ELECTRONICS', 'BAGGAGE',
          'SELF-SERVICE STORAGE', 'PET', 'LIMITED PORTABLE ELECTRONICS', 'LIMITED TRAVEL BAGGAGE',
          'PERSONAL PROPERTY STORAGE', 'LIMITED RENTAL CAR', 'LIMITED CREDIT', 'LIMITED CROP'
        ) THEN
          RETURN 'excluded';
        END IF;
      END LOOP;
      RETURN 'held';
    END IF;

    FOREACH norm IN ARRAY license_tokens LOOP
      IF norm LIKE 'LIMITED LINES%' OR norm IN (
        'LIMITED LINES', 'CREDIT', 'TRAVEL', 'CAR RENTAL', 'PORTABLE ELECTRONICS', 'BAGGAGE',
        'SELF-SERVICE STORAGE', 'PET', 'LIMITED PORTABLE ELECTRONICS', 'LIMITED TRAVEL BAGGAGE',
        'PERSONAL PROPERTY STORAGE', 'LIMITED RENTAL CAR', 'LIMITED CREDIT', 'LIMITED CROP'
      ) THEN
        RETURN 'excluded';
      END IF;
    END LOOP;
    RETURN 'held';
  END IF;

  IF jurisdiction IN ('MS', 'VT') THEN
    IF cardinality(tokens) = 0 AND cardinality(quals) = 0 THEN
      RETURN 'unresolved';
    END IF;
    FOREACH norm IN ARRAY tokens || quals LOOP
      IF norm LIKE '%ADJUSTER%' THEN
        RETURN 'excluded';
      END IF;
    END LOOP;
    RETURN 'producer';
  END IF;

  FOREACH norm IN ARRAY tokens || quals LOOP
    core := regexp_replace(norm, '^(NON-?RESIDENT|NON RESIDENT|NON-?RES)\s+', '');
    IF jurisdiction = 'FL' AND (
      norm = 'AGENCY LICENSE' OR core = 'AGENCY LICENSE'
    ) THEN
      has_agency := true;
    ELSIF jurisdiction = 'TX' AND norm IN (
      'GENERAL LINES AGENCY', 'LIFE AGENCY', 'PERS LINES PROP AND CAS AGENCY', 'COUNTY MUTUAL AGENCY'
    ) THEN
      has_agency := true;
    ELSIF jurisdiction = 'OH' AND norm = 'MAJOR LINES' THEN
      has_agency := true;
    ELSIF jurisdiction = 'FL' AND (
      norm IN (
        'TITLE INS AGENCY - CORP OR FIRM', 'NONRESIDENT TITLE AGENCY', 'NON-RESIDENT TITLE AGENCY'
      )
      OR core IN (
        'TITLE INS AGENCY - CORP OR FIRM', 'NONRESIDENT TITLE AGENCY', 'NON-RESIDENT TITLE AGENCY'
      )
    ) THEN
      has_title := true;
    ELSIF jurisdiction = 'TX' AND norm = 'TITLE AGENCY' THEN
      has_title := true;
    ELSIF jurisdiction = 'OH' AND norm IN ('TITLE', 'TITLE INSURANCE', 'TITLE INSURANCE MARKETING REP') THEN
      has_title := true;
    ELSIF jurisdiction = 'OH' AND norm = 'AGENCY' THEN
      NULL;
    ELSIF jurisdiction = 'FL' AND (
      norm LIKE '%CREDIT UNION%' OR norm LIKE '%CHARTER%'
    ) THEN
      has_unknown := true;
    ELSIF jurisdiction = 'FL' AND (
      norm IN (
        'SERVICE WARRANTY', 'AUTOMOBILE WARRANTY', 'HOME WARRANTY', 'PUBLIC ADJUSTING FIRM',
        'INDEPENDENT ADJUSTING FIRM', 'MANAGING GENERAL AGENT', 'REINSURANCE INTERMEDIARY BROKER',
        'REINSURANCE INTERMEDIARY MANAGER', 'PORTABLE ELECTRONICS OR EYEWEAR - AGENT',
        'NON-RES PORTABLE ELECTRONICS OR EYEWEAR - AGENT', 'PORTABLE ELECTRONICS OR EYEWEAR LEAD - AGENT',
        'NON-RES PORTABLE ELECTRONICS OR EYEWEAR LEAD-AGENT', 'IN-TRANSIT & STORAGE PERS PROP', 'CREDIT',
        'NONRESIDENT CREDIT INSURANCE AGENT', 'RESIDENT TRAVEL INSURANCE', 'NON-RESIDENT TRAVEL INSURANCE',
        'RESIDENT MOTOR VEHICLE RENTAL', 'NON RESIDENT MOTOR VEHICLE RENTAL', 'BAIL BOND AGENCY LICENSE'
      )
      OR (norm LIKE '%WARRANTY%' AND norm NOT LIKE '%TITLE%')
      OR norm LIKE '%ADJUSTING FIRM%'
      OR norm LIKE '%ADJUSTER%'
      OR norm LIKE '%LEGAL EXPENSE%'
      OR norm LIKE '%BAIL%'
      OR norm LIKE '%SURPLUS%'
      OR norm LIKE '%REINSURANCE%'
      OR norm LIKE '%PORTABLE%'
      OR norm LIKE '%IN-TRANSIT%'
      OR norm LIKE '%RENTAL%'
      OR norm LIKE '%TRAVEL%'
      OR (norm LIKE '%CREDIT%' AND norm NOT LIKE '%CREDIT UNION%' AND norm NOT LIKE '%CHARTER%')
      OR (norm LIKE '%TITLE%' AND norm NOT LIKE '%AGENCY%')
      OR norm LIKE '%LIMITED%'
      OR core LIKE '%LIMITED%'
      OR core IN (
        'SERVICE WARRANTY', 'AUTOMOBILE WARRANTY', 'HOME WARRANTY', 'PUBLIC ADJUSTING FIRM',
        'INDEPENDENT ADJUSTING FIRM', 'MANAGING GENERAL AGENT', 'REINSURANCE INTERMEDIARY BROKER',
        'REINSURANCE INTERMEDIARY MANAGER', 'PORTABLE ELECTRONICS OR EYEWEAR - AGENT',
        'NON-RES PORTABLE ELECTRONICS OR EYEWEAR - AGENT', 'PORTABLE ELECTRONICS OR EYEWEAR LEAD - AGENT',
        'NON-RES PORTABLE ELECTRONICS OR EYEWEAR LEAD-AGENT', 'IN-TRANSIT & STORAGE PERS PROP', 'CREDIT',
        'NONRESIDENT CREDIT INSURANCE AGENT', 'RESIDENT TRAVEL INSURANCE', 'NON-RESIDENT TRAVEL INSURANCE',
        'RESIDENT MOTOR VEHICLE RENTAL', 'NON RESIDENT MOTOR VEHICLE RENTAL', 'BAIL BOND AGENCY LICENSE'
      )
    ) THEN
      has_excluded := true;
    ELSIF jurisdiction = 'TX' AND (
      norm IN (
        'SURPLUS LINES AGENCY', 'MANAGING GENERAL AGENCY', 'SPECIALTY INSURANCE AGENCY',
        'REINSURANCE BROKER', 'REINSURANCE MANAGER', 'RISK MANAGER AGENCY', 'LIFE STLMT BROKER',
        'LIFE STLMT PROVIDER', 'LIFE STLMT LE ESTIMATOR', 'LIFE SETTLEMENT BROKER',
        'LIFE SETTLEMENT PROVIDER', 'LIFE SETTLEMENT LE ESTIMATOR', 'LIMITED LINES AGENCY',
        'PRE-NEED AGENCY', 'ADJUSTER', 'PUBLIC INSURANCE ADJUSTER', 'LI AGY NOT EXCEEDING $25,000',
        'TITLE DIRECT OPERATIONS', 'DISCOUNT HTHCARE PRGM OPER REG', 'DISCOUNT HEALTHCARE'
      )
      OR norm LIKE '%SURPLUS%'
      OR norm LIKE '%REINSURANCE%'
      OR norm LIKE '%LIFE STLMT%'
      OR norm LIKE '%LIFE STLMNT%'
      OR norm LIKE '%LIFE SETTLEMENT%'
      OR norm LIKE '%DISCOUNT HTHCARE%'
      OR norm LIKE '%DISCOUNT HEALTH%'
    ) THEN
      has_excluded := true;
    ELSIF jurisdiction = 'OH' AND (
      norm IN (
        'LIMITED LINES', 'LIMITED LINES PORTABLE ELECTRONICS', 'LIMITED LINES SELF-SERVICE STORAGE',
        'MANAGING GENERAL AGENT', 'SURPLUS LINES', 'SURETY BAIL BOND', 'NAVIGATOR',
        'THIRD PARTY ADMINISTRATOR', 'PUBLIC INSURANCE ADJUSTER', 'PUBLIC INSURANCE ADJUSTER AGENT',
        'REINSURANCE INTERMEDIARY BROKER', 'REINSURANCE INTERMEDIARY MANAGER', 'VIATICAL SETTLEMENT BROKER'
      )
      OR norm LIKE 'LIMITED LINES%'
    ) THEN
      has_excluded := true;
    ELSIF jurisdiction = 'FL' AND (
      norm IN (
        'GEN LINES (PROP & CAS)', 'LIFE & VARIABLE ANNUITY', 'GENERAL LINES (PROP & CAS)',
        'PERSONAL LINES AGENT', 'LIFE', 'HEALTH', 'LIFE & HEALTH', 'LIFE INCL VARIABLE ANNUITY',
        'LIFE INCL VAR ANNUITY & HEALTH', 'CUSTOMER REPRESENTATIVE', 'TEMPORARY'
      )
      OR core IN (
        'GEN LINES (PROP & CAS)', 'LIFE & VARIABLE ANNUITY', 'GENERAL LINES (PROP & CAS)',
        'PERSONAL LINES AGENT', 'LIFE', 'HEALTH', 'LIFE & HEALTH', 'LIFE INCL VARIABLE ANNUITY',
        'LIFE INCL VAR ANNUITY & HEALTH', 'CUSTOMER REPRESENTATIVE', 'TEMPORARY'
      )
    ) THEN
      NULL;
    ELSE
      has_unknown := true;
    END IF;
    IF jurisdiction = 'FL' AND NOT (
      norm IN (
        'GEN LINES (PROP & CAS)', 'LIFE & VARIABLE ANNUITY', 'GENERAL LINES (PROP & CAS)',
        'PERSONAL LINES AGENT', 'LIFE', 'HEALTH', 'LIFE & HEALTH', 'LIFE INCL VARIABLE ANNUITY',
        'LIFE INCL VAR ANNUITY & HEALTH', 'CUSTOMER REPRESENTATIVE', 'TEMPORARY'
      )
      OR core IN (
        'GEN LINES (PROP & CAS)', 'LIFE & VARIABLE ANNUITY', 'GENERAL LINES (PROP & CAS)',
        'PERSONAL LINES AGENT', 'LIFE', 'HEALTH', 'LIFE & HEALTH', 'LIFE INCL VARIABLE ANNUITY',
        'LIFE INCL VAR ANNUITY & HEALTH', 'CUSTOMER REPRESENTATIVE', 'TEMPORARY'
      )
    ) THEN
      seen := seen || norm;
    END IF;
  END LOOP;

  IF cardinality(tokens) + cardinality(quals) = 0 THEN
    IF jurisdiction = 'OH' THEN
      RETURN 'held';
    END IF;
    RETURN 'unresolved';
  END IF;
  IF has_agency THEN
    RETURN 'agency';
  END IF;
  IF has_title THEN
    RETURN 'title';
  END IF;
  IF has_excluded THEN
    RETURN 'excluded';
  END IF;
  IF jurisdiction = 'FL' AND cardinality(seen) = 0 THEN
    RETURN 'unresolved';
  END IF;
  IF has_unknown THEN
    RETURN 'held';
  END IF;
  RETURN 'held';
END;
$fn$;

COMMENT ON FUNCTION public.r5_discovery_class(text, text[], text[], text) IS
  'INS-THUNDERSTORM-001A-R5 policy ins-thunderstorm-001a-r6. NOT APPLIED until this draft is authorized. Mirrors discovery-policy.ts. Do not edit source rows when a count gate disagrees.';

CREATE TABLE IF NOT EXISTS public.provider_discovery_membership (
  provider_id uuid NOT NULL REFERENCES public.providers (id) ON DELETE CASCADE,
  jurisdiction text NOT NULL CHECK (jurisdiction IN ('FL', 'TX', 'NV', 'OH', 'MS', 'VT')),
  discovery_class text NOT NULL CHECK (
    discovery_class IN ('agency', 'title', 'excluded', 'held', 'unresolved', 'producer')
  ),
  classification_evidence text NOT NULL CHECK (
    classification_evidence IN ('class', 'loa_only', 'absent')
  ),
  license_numbers_folded text[] NOT NULL DEFAULT '{}',
  source_table text NOT NULL,
  source_record_id text NOT NULL,
  policy_version text NOT NULL,
  projected_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider_id, jurisdiction)
);

COMMENT ON TABLE public.provider_discovery_membership IS
  'Provider plus jurisdiction discovery membership. Absent rows are not projected and are not held. NOT APPLIED from the R5 candidate.';

ALTER TABLE public.provider_discovery_membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_discovery_membership FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.provider_discovery_membership FROM PUBLIC;
REVOKE ALL ON TABLE public.provider_discovery_membership FROM anon;
REVOKE ALL ON TABLE public.provider_discovery_membership FROM authenticated;
REVOKE ALL ON FUNCTION public.r5_discovery_class(text, text[], text[], text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.r5_fold_license_numbers(
  p_license_info jsonb,
  p_source_number text
) RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $fold$
  SELECT coalesce(array_agg(DISTINCT folded), ARRAY[]::text[])
  FROM (
    SELECT upper(regexp_replace(num, '\s+', '', 'g')) AS folded
    FROM (
      SELECT p_source_number AS num
      UNION ALL
      SELECT elem->>'license_number'
      FROM jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(p_license_info->'licenses') = 'array' THEN p_license_info->'licenses'
          ELSE '[]'::jsonb
        END
      ) AS elem
    ) AS raw_numbers
    WHERE num IS NOT NULL AND btrim(num) <> ''
  ) AS folded_numbers
  WHERE folded <> ''
$fold$;

COMMENT ON FUNCTION public.r5_fold_license_numbers(jsonb, text) IS
  'Exact license keys for every stored number. Whitespace is removed. Punctuation and leading zeros stay. No fixed slot. NOT APPLIED.';

REVOKE ALL ON FUNCTION public.r5_fold_license_numbers(jsonb, text) FROM PUBLIC;

CREATE TABLE IF NOT EXISTS public.provider_discovery_backfill_cursor (
  jurisdiction text PRIMARY KEY CHECK (jurisdiction IN ('FL', 'TX', 'NV', 'OH', 'MS', 'VT')),
  last_provider_id uuid NOT NULL,
  rows_written integer NOT NULL DEFAULT 0,
  completed_at timestamptz
);

COMMENT ON TABLE public.provider_discovery_backfill_cursor IS
  'Backfill cursor. One row per jurisdiction. NOT APPLIED from the R5 candidate.';

ALTER TABLE public.provider_discovery_backfill_cursor ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_discovery_backfill_cursor FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.provider_discovery_backfill_cursor FROM PUBLIC;
REVOKE ALL ON TABLE public.provider_discovery_backfill_cursor FROM anon;
REVOKE ALL ON TABLE public.provider_discovery_backfill_cursor FROM authenticated;

CREATE TABLE IF NOT EXISTS public.provider_discovery_projection_status (
  id integer PRIMARY KEY CHECK (id = 1),
  policy_version text NOT NULL,
  backfill_completed_at timestamptz,
  counts_verified_at timestamptz,
  access_granted_at timestamptz,
  refresh_installed_at timestamptz,
  final_verified_at timestamptz
);

ALTER TABLE public.provider_discovery_projection_status
  ADD COLUMN IF NOT EXISTS final_verified_at timestamptz;

COMMENT ON TABLE public.provider_discovery_projection_status IS
  'One row. Activation requires backfill, count verification, access, refresh, and final verification after refresh. Backfill alone is not authorization. NOT APPLIED from the R6 candidate.';

ALTER TABLE public.provider_discovery_projection_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_discovery_projection_status FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.provider_discovery_projection_status FROM PUBLIC;
REVOKE ALL ON TABLE public.provider_discovery_projection_status FROM anon;
REVOKE ALL ON TABLE public.provider_discovery_projection_status FROM authenticated;

-- No CREATE POLICY in this file. No GRANT in this file.
