-- INS-THUNDERSTORM-001A-R5 backfill
-- Status: NOT APPLIED. NOT AUTHORIZED.
-- Each call of r5_backfill_next_batch writes the next published-provider batch
-- after the stored cursor and then moves that cursor forward.
-- Repeat the SELECT for a jurisdiction until it returns 0.
-- A return of 0 sets completed_at. Later calls return 0 without writing.
-- The cursor update and the membership write commit together.
-- A failed call leaves the cursor where it was. The next call retries that batch.
-- ON CONFLICT makes the retry idempotent and does not replace manual_exception.
-- LIMIT 2000. Do not wrap the repeats in one transaction.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.
-- On SQLSTATE 55P03, stop. Do not raise lock_timeout.
-- Grain is a row in public.providers linked by the state promotion bridge.
-- source_record_id for Florida is dfs_producers.id through dfs_provider_promotions.
-- It is not an individual dfs_license_raw row.
-- License numbers use r5_fold_license_numbers: every stored number, no fixed slot.
-- Whitespace is removed. Punctuation and leading zeros stay.
-- If a later count gate disagrees, stop. Do not change source rows to force a count.
-- Policy version ins-thunderstorm-001a-r6.

SET lock_timeout = '3s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public.r5_backfill_next_batch(p_jurisdiction text)
RETURNS integer
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  cursor_id uuid;
  already_done timestamptz;
  written integer := 0;
  last_id uuid;
BEGIN
  IF p_jurisdiction NOT IN ('FL', 'TX', 'NV', 'OH', 'MS', 'VT') THEN
    RAISE EXCEPTION 'unsupported jurisdiction %', p_jurisdiction;
  END IF;

  INSERT INTO public.provider_discovery_backfill_cursor (jurisdiction, last_provider_id)
  VALUES (p_jurisdiction, '00000000-0000-0000-0000-000000000000')
  ON CONFLICT (jurisdiction) DO NOTHING;

  SELECT last_provider_id, completed_at
    INTO cursor_id, already_done
  FROM public.provider_discovery_backfill_cursor
  WHERE jurisdiction = p_jurisdiction
  FOR UPDATE;

  IF already_done IS NOT NULL THEN
    RETURN 0;
  END IF;

  IF p_jurisdiction = 'FL' THEN
    WITH batch AS (
      SELECT
        p.id AS provider_id,
        dp.id AS producer_id,
        dp.lines_of_authority,
        public.r5_discovery_class('FL', dp.lines_of_authority, ARRAY[]::text[], NULL) AS discovery_class,
        public.r5_fold_license_numbers(p.license_info, dp.license_number) AS license_numbers_folded
      FROM public.providers AS p
      JOIN public.dfs_provider_promotions AS dpp ON dpp.provider_id = p.id
      JOIN public.dfs_producers AS dp ON dp.id = dpp.producer_id
      WHERE p.id > cursor_id
        AND p.verified IS TRUE
      ORDER BY p.id
      LIMIT 2000
    ),
    written_rows AS (
      INSERT INTO public.provider_discovery_membership (
        provider_id, jurisdiction, discovery_class, classification_evidence,
        license_numbers_folded, source_table, source_record_id, policy_version
      )
      SELECT
        batch.provider_id,
        'FL',
        batch.discovery_class,
        CASE
          WHEN batch.discovery_class = 'unresolved' AND cardinality(batch.lines_of_authority) = 0 THEN 'absent'
          WHEN batch.discovery_class = 'unresolved' THEN 'loa_only'
          ELSE 'class'
        END,
        batch.license_numbers_folded,
        'dfs_producers',
        batch.producer_id::text,
        'ins-thunderstorm-001a-r6'
      FROM batch
      ON CONFLICT (provider_id, jurisdiction) DO UPDATE
      SET discovery_class = EXCLUDED.discovery_class,
          classification_evidence = EXCLUDED.classification_evidence,
          license_numbers_folded = EXCLUDED.license_numbers_folded,
          source_table = EXCLUDED.source_table,
          source_record_id = EXCLUDED.source_record_id,
          policy_version = EXCLUDED.policy_version,
          projected_at = now()
      WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception'
      RETURNING provider_id
    )
    SELECT count(batch.provider_id)::integer,
           (SELECT picked.provider_id FROM batch AS picked ORDER BY picked.provider_id DESC LIMIT 1)
      INTO written, last_id
    FROM batch
    LEFT JOIN written_rows ON written_rows.provider_id = batch.provider_id;
  ELSIF p_jurisdiction = 'TX' THEN
    WITH batch AS (
      SELECT p.id AS provider_id, tp.id AS producer_id,
             public.r5_discovery_class('TX', tp.license_types, tp.qualifications, NULL) AS discovery_class,
             public.r5_fold_license_numbers(p.license_info, tp.license_number) AS license_numbers_folded
      FROM public.providers AS p
      JOIN public.tdi_provider_promotions AS bridge ON bridge.provider_id = p.id
      JOIN public.tdi_producers AS tp ON tp.id = bridge.producer_id
      WHERE p.id > cursor_id
        AND p.verified IS TRUE
      ORDER BY p.id
      LIMIT 2000
    ),
    written_rows AS (
      INSERT INTO public.provider_discovery_membership (
        provider_id, jurisdiction, discovery_class, classification_evidence,
        license_numbers_folded, source_table, source_record_id, policy_version
      )
      SELECT batch.provider_id, 'TX', batch.discovery_class,
             CASE WHEN batch.discovery_class = 'unresolved' THEN 'absent' ELSE 'class' END,
             batch.license_numbers_folded, 'tdi_producers', batch.producer_id::text,
             'ins-thunderstorm-001a-r6'
      FROM batch
      ON CONFLICT (provider_id, jurisdiction) DO UPDATE
      SET discovery_class = EXCLUDED.discovery_class,
          classification_evidence = EXCLUDED.classification_evidence,
          license_numbers_folded = EXCLUDED.license_numbers_folded,
          source_table = EXCLUDED.source_table,
          source_record_id = EXCLUDED.source_record_id,
          policy_version = EXCLUDED.policy_version,
          projected_at = now()
      WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception'
      RETURNING provider_id
    )
    SELECT count(batch.provider_id)::integer,
           (SELECT picked.provider_id FROM batch AS picked ORDER BY picked.provider_id DESC LIMIT 1)
      INTO written, last_id
    FROM batch
    LEFT JOIN written_rows ON written_rows.provider_id = batch.provider_id;
  ELSIF p_jurisdiction = 'NV' THEN
    WITH batch AS (
      SELECT p.id AS provider_id, np.id AS producer_id,
             public.r5_discovery_class('NV', np.license_types, np.qualifications, np.firm_license_type) AS discovery_class,
             public.r5_fold_license_numbers(p.license_info, np.license_number) AS license_numbers_folded
      FROM public.providers AS p
      JOIN public.nv_provider_promotions AS bridge ON bridge.provider_id = p.id
      JOIN public.nv_producers AS np ON np.id = bridge.producer_id
      WHERE p.id > cursor_id
        AND p.verified IS TRUE
      ORDER BY p.id
      LIMIT 2000
    ),
    written_rows AS (
      INSERT INTO public.provider_discovery_membership (
        provider_id, jurisdiction, discovery_class, classification_evidence,
        license_numbers_folded, source_table, source_record_id, policy_version
      )
      SELECT batch.provider_id, 'NV', batch.discovery_class,
             CASE WHEN batch.discovery_class = 'unresolved' THEN 'absent' ELSE 'class' END,
             batch.license_numbers_folded, 'nv_producers', batch.producer_id::text,
             'ins-thunderstorm-001a-r6'
      FROM batch
      ON CONFLICT (provider_id, jurisdiction) DO UPDATE
      SET discovery_class = EXCLUDED.discovery_class,
          classification_evidence = EXCLUDED.classification_evidence,
          license_numbers_folded = EXCLUDED.license_numbers_folded,
          source_table = EXCLUDED.source_table,
          source_record_id = EXCLUDED.source_record_id,
          policy_version = EXCLUDED.policy_version,
          projected_at = now()
      WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception'
      RETURNING provider_id
    )
    SELECT count(batch.provider_id)::integer,
           (SELECT picked.provider_id FROM batch AS picked ORDER BY picked.provider_id DESC LIMIT 1)
      INTO written, last_id
    FROM batch
    LEFT JOIN written_rows ON written_rows.provider_id = batch.provider_id;
  ELSIF p_jurisdiction = 'OH' THEN
    WITH batch AS (
      SELECT p.id AS provider_id, op.id AS producer_id,
             public.r5_discovery_class('OH', op.license_types, op.qualifications, NULL) AS discovery_class,
             CASE
               WHEN coalesce(cardinality(op.license_types), 0) = 0
                AND coalesce(cardinality(op.qualifications), 0) = 0 THEN 'absent'
               WHEN public.r5_discovery_class('OH', op.license_types, op.qualifications, NULL) = 'unresolved' THEN 'absent'
               ELSE 'class'
             END AS classification_evidence,
             public.r5_fold_license_numbers(p.license_info, op.license_number) AS license_numbers_folded
      FROM public.providers AS p
      JOIN public.odi_provider_promotions AS bridge ON bridge.provider_id = p.id
      JOIN public.odi_producers AS op ON op.id = bridge.producer_id
      WHERE p.id > cursor_id
        AND p.verified IS TRUE
      ORDER BY p.id
      LIMIT 2000
    ),
    written_rows AS (
      INSERT INTO public.provider_discovery_membership (
        provider_id, jurisdiction, discovery_class, classification_evidence,
        license_numbers_folded, source_table, source_record_id, policy_version
      )
      SELECT batch.provider_id, 'OH', batch.discovery_class,
             batch.classification_evidence,
             batch.license_numbers_folded, 'odi_producers', batch.producer_id::text,
             'ins-thunderstorm-001a-r6'
      FROM batch
      ON CONFLICT (provider_id, jurisdiction) DO UPDATE
      SET discovery_class = EXCLUDED.discovery_class,
          classification_evidence = EXCLUDED.classification_evidence,
          license_numbers_folded = EXCLUDED.license_numbers_folded,
          source_table = EXCLUDED.source_table,
          source_record_id = EXCLUDED.source_record_id,
          policy_version = EXCLUDED.policy_version,
          projected_at = now()
      WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception'
      RETURNING provider_id
    )
    SELECT count(batch.provider_id)::integer,
           (SELECT picked.provider_id FROM batch AS picked ORDER BY picked.provider_id DESC LIMIT 1)
      INTO written, last_id
    FROM batch
    LEFT JOIN written_rows ON written_rows.provider_id = batch.provider_id;
  ELSIF p_jurisdiction = 'MS' THEN
    WITH batch AS (
      SELECT p.id AS provider_id, mp.id AS producer_id,
             public.r5_discovery_class('MS', mp.license_types, mp.qualifications, NULL) AS discovery_class,
             public.r5_fold_license_numbers(p.license_info, mp.license_number) AS license_numbers_folded
      FROM public.providers AS p
      JOIN public.ms_provider_promotions AS bridge ON bridge.provider_id = p.id
      JOIN public.ms_producers AS mp ON mp.id = bridge.producer_id
      WHERE p.id > cursor_id
        AND p.verified IS TRUE
      ORDER BY p.id
      LIMIT 2000
    ),
    written_rows AS (
      INSERT INTO public.provider_discovery_membership (
        provider_id, jurisdiction, discovery_class, classification_evidence,
        license_numbers_folded, source_table, source_record_id, policy_version
      )
      SELECT batch.provider_id, 'MS', batch.discovery_class,
             CASE WHEN batch.discovery_class = 'unresolved' THEN 'absent' ELSE 'class' END,
             batch.license_numbers_folded, 'ms_producers', batch.producer_id::text,
             'ins-thunderstorm-001a-r6'
      FROM batch
      ON CONFLICT (provider_id, jurisdiction) DO UPDATE
      SET discovery_class = EXCLUDED.discovery_class,
          classification_evidence = EXCLUDED.classification_evidence,
          license_numbers_folded = EXCLUDED.license_numbers_folded,
          source_table = EXCLUDED.source_table,
          source_record_id = EXCLUDED.source_record_id,
          policy_version = EXCLUDED.policy_version,
          projected_at = now()
      WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception'
      RETURNING provider_id
    )
    SELECT count(batch.provider_id)::integer,
           (SELECT picked.provider_id FROM batch AS picked ORDER BY picked.provider_id DESC LIMIT 1)
      INTO written, last_id
    FROM batch
    LEFT JOIN written_rows ON written_rows.provider_id = batch.provider_id;
  ELSE
    WITH batch AS (
      SELECT p.id AS provider_id, vp.id AS producer_id,
             public.r5_discovery_class('VT', vp.license_types, vp.qualifications, NULL) AS discovery_class,
             public.r5_fold_license_numbers(p.license_info, vp.license_number) AS license_numbers_folded
      FROM public.providers AS p
      JOIN public.vt_provider_promotions AS bridge ON bridge.provider_id = p.id
      JOIN public.vt_producers AS vp ON vp.id = bridge.producer_id
      WHERE p.id > cursor_id
        AND p.verified IS TRUE
      ORDER BY p.id
      LIMIT 2000
    ),
    written_rows AS (
      INSERT INTO public.provider_discovery_membership (
        provider_id, jurisdiction, discovery_class, classification_evidence,
        license_numbers_folded, source_table, source_record_id, policy_version
      )
      SELECT batch.provider_id, 'VT', batch.discovery_class,
             CASE WHEN batch.discovery_class = 'unresolved' THEN 'absent' ELSE 'class' END,
             batch.license_numbers_folded, 'vt_producers', batch.producer_id::text,
             'ins-thunderstorm-001a-r6'
      FROM batch
      ON CONFLICT (provider_id, jurisdiction) DO UPDATE
      SET discovery_class = EXCLUDED.discovery_class,
          classification_evidence = EXCLUDED.classification_evidence,
          license_numbers_folded = EXCLUDED.license_numbers_folded,
          source_table = EXCLUDED.source_table,
          source_record_id = EXCLUDED.source_record_id,
          policy_version = EXCLUDED.policy_version,
          projected_at = now()
      WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception'
      RETURNING provider_id
    )
    SELECT count(batch.provider_id)::integer,
           (SELECT picked.provider_id FROM batch AS picked ORDER BY picked.provider_id DESC LIMIT 1)
      INTO written, last_id
    FROM batch
    LEFT JOIN written_rows ON written_rows.provider_id = batch.provider_id;
  END IF;

  IF written = 0 THEN
    UPDATE public.provider_discovery_backfill_cursor
    SET completed_at = now()
    WHERE jurisdiction = p_jurisdiction
      AND completed_at IS NULL;
    RETURN 0;
  END IF;

  IF last_id IS NULL OR NOT (last_id > cursor_id) THEN
    RAISE EXCEPTION 'backfill cursor did not advance for %', p_jurisdiction;
  END IF;

  UPDATE public.provider_discovery_backfill_cursor
  SET last_provider_id = last_id,
      rows_written = rows_written + written,
      completed_at = NULL
  WHERE jurisdiction = p_jurisdiction;
  RETURN written;
END;
$fn$;

REVOKE ALL ON FUNCTION public.r5_backfill_next_batch(text) FROM PUBLIC;

-- Repeat each SELECT until it returns 0. The stored cursor advances on each non-zero return.
SELECT public.r5_backfill_next_batch('FL');
SELECT public.r5_backfill_next_batch('TX');
SELECT public.r5_backfill_next_batch('NV');
SELECT public.r5_backfill_next_batch('OH');
SELECT public.r5_backfill_next_batch('MS');
SELECT public.r5_backfill_next_batch('VT');

-- Approved manual exceptions. These three ids only. Not a general bypass.
-- Opero / Menlo: Texas agency and Vermont producer. No other jurisdiction is classified here.
INSERT INTO public.provider_discovery_membership (
  provider_id, jurisdiction, discovery_class, classification_evidence,
  license_numbers_folded, source_table, source_record_id, policy_version
)
SELECT
  'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
  'TX',
  'agency',
  'class',
  ARRAY[]::text[],
  'manual_exception',
  'c5f1e44f-8f30-4104-a49b-7ca721ad75ad',
  'ins-thunderstorm-001a-r6'
WHERE EXISTS (
  SELECT 1 FROM public.providers WHERE id = 'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid
)
ON CONFLICT (provider_id, jurisdiction) DO UPDATE
SET
  discovery_class = 'agency',
  classification_evidence = 'class',
  source_table = 'manual_exception',
  source_record_id = 'c5f1e44f-8f30-4104-a49b-7ca721ad75ad',
  policy_version = 'ins-thunderstorm-001a-r6',
  projected_at = now();

INSERT INTO public.provider_discovery_membership (
  provider_id, jurisdiction, discovery_class, classification_evidence,
  license_numbers_folded, source_table, source_record_id, policy_version
)
SELECT
  'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
  'VT',
  'producer',
  'class',
  ARRAY[]::text[],
  'manual_exception',
  'c5f1e44f-8f30-4104-a49b-7ca721ad75ad',
  'ins-thunderstorm-001a-r6'
WHERE EXISTS (
  SELECT 1 FROM public.providers WHERE id = 'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid
)
ON CONFLICT (provider_id, jurisdiction) DO UPDATE
SET
  discovery_class = 'producer',
  classification_evidence = 'class',
  source_table = 'manual_exception',
  source_record_id = 'c5f1e44f-8f30-4104-a49b-7ca721ad75ad',
  policy_version = 'ins-thunderstorm-001a-r6',
  projected_at = now();

-- BBS Insurance Inc and 1ST WIN INSURANCE, LLC. Hold only states already on the provider.
-- Do not invent a jurisdiction. These rows are outside the held census of 9.
INSERT INTO public.provider_discovery_membership (
  provider_id, jurisdiction, discovery_class, classification_evidence,
  license_numbers_folded, source_table, source_record_id, policy_version
)
SELECT
  p.id,
  state_code,
  'held',
  'class',
  ARRAY[]::text[],
  'manual_exception',
  p.id::text,
  'ins-thunderstorm-001a-r6'
FROM public.providers AS p
CROSS JOIN LATERAL unnest(p.states_licensed) AS state_code
WHERE p.id IN (
  'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
  '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
)
  AND state_code IN ('FL', 'TX', 'NV', 'OH', 'MS', 'VT')
ON CONFLICT (provider_id, jurisdiction) DO UPDATE
SET
  discovery_class = 'held',
  classification_evidence = 'class',
  source_table = 'manual_exception',
  source_record_id = EXCLUDED.source_record_id,
  policy_version = 'ins-thunderstorm-001a-r6',
  projected_at = now();

-- Stamp backfill only. This does not authorize activation.
-- Count verification, access, and refresh stamp their own columns later.
-- Do not require BBS or 1ST WIN to have an in-scope membership. A state
-- outside FL, TX, NV, OH, MS, and VT is not added and does not block this stamp.
INSERT INTO public.provider_discovery_projection_status (id, policy_version, backfill_completed_at)
SELECT 1, 'ins-thunderstorm-001a-r6', now()
WHERE (
  SELECT count(*)
  FROM public.provider_discovery_backfill_cursor
  WHERE jurisdiction IN ('FL', 'TX', 'NV', 'OH', 'MS', 'VT')
    AND completed_at IS NOT NULL
) = 6
ON CONFLICT (id) DO UPDATE
SET policy_version = EXCLUDED.policy_version,
    backfill_completed_at = EXCLUDED.backfill_completed_at;
