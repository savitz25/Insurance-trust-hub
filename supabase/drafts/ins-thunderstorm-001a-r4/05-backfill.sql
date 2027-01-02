-- INS-THUNDERSTORM-001A-R4 backfill
-- Status: NOT APPLIED. NOT AUTHORIZED.
-- Idempotent. Each statement is one batch. Repeat a state statement until it writes 0 rows.
-- Advance the cursor uuid to the greatest provider_id returned by the batch before it.
-- The first cursor is 00000000-0000-0000-0000-000000000000.
-- LIMIT 2000. Do not wrap the repeats in one transaction.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.
-- On SQLSTATE 55P03, stop. Do not raise lock_timeout.
-- Required privilege: INSERT and UPDATE on provider_discovery_membership and SELECT on the bridges.
-- source_record_id for Florida is dfs_producers.id through dfs_provider_promotions.
-- It is not an individual dfs_license_raw row.
-- Rows already marked manual_exception are left in place.
-- If a later count gate disagrees, stop. Do not change source rows to force a count.
-- Policy version ins-thunderstorm-001a-r4.1.

SET lock_timeout = '3s';
SET statement_timeout = '20s';

INSERT INTO public.provider_discovery_membership (
  provider_id,
  jurisdiction,
  discovery_class,
  classification_evidence,
  license_numbers_folded,
  source_table,
  source_record_id,
  policy_version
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
  CASE
    WHEN btrim(coalesce(batch.license_number, '')) = '' THEN ARRAY[]::text[]
    ELSE ARRAY[upper(regexp_replace(batch.license_number, '\s+', '', 'g'))]
  END,
  'dfs_producers',
  batch.producer_id::text,
  'ins-thunderstorm-001a-r4.1'
FROM (
  SELECT
    p.id AS provider_id,
    dp.id AS producer_id,
    dp.license_number,
    dp.lines_of_authority,
    public.r4_discovery_class('FL', dp.lines_of_authority, ARRAY[]::text[], NULL) AS discovery_class
  FROM public.providers AS p
  JOIN public.dfs_provider_promotions AS dpp
    ON dpp.provider_id = p.id
  JOIN public.dfs_producers AS dp
    ON dp.id = dpp.producer_id
  WHERE p.id > '00000000-0000-0000-0000-000000000000'::uuid
  ORDER BY p.id
  LIMIT 2000
) AS batch
ON CONFLICT (provider_id, jurisdiction) DO UPDATE
SET
  discovery_class = EXCLUDED.discovery_class,
  classification_evidence = EXCLUDED.classification_evidence,
  license_numbers_folded = EXCLUDED.license_numbers_folded,
  source_table = EXCLUDED.source_table,
  source_record_id = EXCLUDED.source_record_id,
  policy_version = EXCLUDED.policy_version,
  projected_at = now()
WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception';

INSERT INTO public.provider_discovery_membership (
  provider_id, jurisdiction, discovery_class, classification_evidence,
  license_numbers_folded, source_table, source_record_id, policy_version
)
SELECT
  batch.provider_id, 'TX', batch.discovery_class, 'class',
  CASE WHEN btrim(coalesce(batch.license_number, '')) = '' THEN ARRAY[]::text[]
       ELSE ARRAY[upper(regexp_replace(batch.license_number, '\s+', '', 'g'))] END,
  'tdi_producers', batch.producer_id::text, 'ins-thunderstorm-001a-r4.1'
FROM (
  SELECT p.id AS provider_id, tp.id AS producer_id, tp.license_number,
         public.r4_discovery_class('TX', tp.license_types, tp.qualifications, NULL) AS discovery_class
  FROM public.providers AS p
  JOIN public.tdi_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.tdi_producers AS tp ON tp.id = bridge.producer_id
  WHERE p.id > '00000000-0000-0000-0000-000000000000'::uuid
  ORDER BY p.id
  LIMIT 2000
) AS batch
ON CONFLICT (provider_id, jurisdiction) DO UPDATE
SET discovery_class = EXCLUDED.discovery_class,
    classification_evidence = EXCLUDED.classification_evidence,
    license_numbers_folded = EXCLUDED.license_numbers_folded,
    source_table = EXCLUDED.source_table,
    source_record_id = EXCLUDED.source_record_id,
    policy_version = EXCLUDED.policy_version,
    projected_at = now()
WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception';

INSERT INTO public.provider_discovery_membership (
  provider_id, jurisdiction, discovery_class, classification_evidence,
  license_numbers_folded, source_table, source_record_id, policy_version
)
SELECT
  batch.provider_id, 'OH', batch.discovery_class, 'class',
  CASE WHEN btrim(coalesce(batch.license_number, '')) = '' THEN ARRAY[]::text[]
       ELSE ARRAY[upper(regexp_replace(batch.license_number, '\s+', '', 'g'))] END,
  'odi_producers', batch.producer_id::text, 'ins-thunderstorm-001a-r4.1'
FROM (
  SELECT p.id AS provider_id, op.id AS producer_id, op.license_number,
         public.r4_discovery_class('OH', op.license_types, op.qualifications, NULL) AS discovery_class
  FROM public.providers AS p
  JOIN public.odi_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.odi_producers AS op ON op.id = bridge.producer_id
  WHERE p.id > '00000000-0000-0000-0000-000000000000'::uuid
  ORDER BY p.id
  LIMIT 2000
) AS batch
ON CONFLICT (provider_id, jurisdiction) DO UPDATE
SET discovery_class = EXCLUDED.discovery_class,
    classification_evidence = EXCLUDED.classification_evidence,
    license_numbers_folded = EXCLUDED.license_numbers_folded,
    source_table = EXCLUDED.source_table,
    source_record_id = EXCLUDED.source_record_id,
    policy_version = EXCLUDED.policy_version,
    projected_at = now()
WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception';

INSERT INTO public.provider_discovery_membership (
  provider_id, jurisdiction, discovery_class, classification_evidence,
  license_numbers_folded, source_table, source_record_id, policy_version
)
SELECT
  batch.provider_id, 'NV', batch.discovery_class, 'class',
  CASE WHEN btrim(coalesce(batch.license_number, '')) = '' THEN ARRAY[]::text[]
       ELSE ARRAY[upper(regexp_replace(batch.license_number, '\s+', '', 'g'))] END,
  'nv_producers', batch.producer_id::text, 'ins-thunderstorm-001a-r4.1'
FROM (
  SELECT p.id AS provider_id, np.id AS producer_id, np.license_number,
         public.r4_discovery_class('NV', np.license_types, np.qualifications, np.firm_license_type) AS discovery_class
  FROM public.providers AS p
  JOIN public.nv_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.nv_producers AS np ON np.id = bridge.producer_id
  WHERE p.id > '00000000-0000-0000-0000-000000000000'::uuid
  ORDER BY p.id
  LIMIT 2000
) AS batch
ON CONFLICT (provider_id, jurisdiction) DO UPDATE
SET discovery_class = EXCLUDED.discovery_class,
    classification_evidence = EXCLUDED.classification_evidence,
    license_numbers_folded = EXCLUDED.license_numbers_folded,
    source_table = EXCLUDED.source_table,
    source_record_id = EXCLUDED.source_record_id,
    policy_version = EXCLUDED.policy_version,
    projected_at = now()
WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception';

INSERT INTO public.provider_discovery_membership (
  provider_id, jurisdiction, discovery_class, classification_evidence,
  license_numbers_folded, source_table, source_record_id, policy_version
)
SELECT
  batch.provider_id, 'MS', batch.discovery_class,
  CASE WHEN batch.discovery_class = 'unresolved' THEN 'absent' ELSE 'class' END,
  CASE WHEN btrim(coalesce(batch.license_number, '')) = '' THEN ARRAY[]::text[]
       ELSE ARRAY[upper(regexp_replace(batch.license_number, '\s+', '', 'g'))] END,
  'ms_producers', batch.producer_id::text, 'ins-thunderstorm-001a-r4.1'
FROM (
  SELECT p.id AS provider_id, mp.id AS producer_id, mp.license_number,
         public.r4_discovery_class('MS', mp.license_types, mp.qualifications, NULL) AS discovery_class
  FROM public.providers AS p
  JOIN public.ms_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.ms_producers AS mp ON mp.id = bridge.producer_id
  WHERE p.id > '00000000-0000-0000-0000-000000000000'::uuid
  ORDER BY p.id
  LIMIT 2000
) AS batch
ON CONFLICT (provider_id, jurisdiction) DO UPDATE
SET discovery_class = EXCLUDED.discovery_class,
    classification_evidence = EXCLUDED.classification_evidence,
    license_numbers_folded = EXCLUDED.license_numbers_folded,
    source_table = EXCLUDED.source_table,
    source_record_id = EXCLUDED.source_record_id,
    policy_version = EXCLUDED.policy_version,
    projected_at = now()
WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception';

INSERT INTO public.provider_discovery_membership (
  provider_id, jurisdiction, discovery_class, classification_evidence,
  license_numbers_folded, source_table, source_record_id, policy_version
)
SELECT
  batch.provider_id, 'VT', batch.discovery_class,
  CASE WHEN batch.discovery_class = 'unresolved' THEN 'absent' ELSE 'class' END,
  CASE WHEN btrim(coalesce(batch.license_number, '')) = '' THEN ARRAY[]::text[]
       ELSE ARRAY[upper(regexp_replace(batch.license_number, '\s+', '', 'g'))] END,
  'vt_producers', batch.producer_id::text, 'ins-thunderstorm-001a-r4.1'
FROM (
  SELECT p.id AS provider_id, vp.id AS producer_id, vp.license_number,
         public.r4_discovery_class('VT', vp.license_types, vp.qualifications, NULL) AS discovery_class
  FROM public.providers AS p
  JOIN public.vt_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.vt_producers AS vp ON vp.id = bridge.producer_id
  WHERE p.id > '00000000-0000-0000-0000-000000000000'::uuid
  ORDER BY p.id
  LIMIT 2000
) AS batch
ON CONFLICT (provider_id, jurisdiction) DO UPDATE
SET discovery_class = EXCLUDED.discovery_class,
    classification_evidence = EXCLUDED.classification_evidence,
    license_numbers_folded = EXCLUDED.license_numbers_folded,
    source_table = EXCLUDED.source_table,
    source_record_id = EXCLUDED.source_record_id,
    policy_version = EXCLUDED.policy_version,
    projected_at = now()
WHERE provider_discovery_membership.source_table IS DISTINCT FROM 'manual_exception';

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
  'ins-thunderstorm-001a-r4.1'
WHERE EXISTS (
  SELECT 1 FROM public.providers WHERE id = 'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid
)
ON CONFLICT (provider_id, jurisdiction) DO UPDATE
SET
  discovery_class = 'agency',
  classification_evidence = 'class',
  source_table = 'manual_exception',
  source_record_id = 'c5f1e44f-8f30-4104-a49b-7ca721ad75ad',
  policy_version = 'ins-thunderstorm-001a-r4.1',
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
  'ins-thunderstorm-001a-r4.1'
WHERE EXISTS (
  SELECT 1 FROM public.providers WHERE id = 'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid
)
ON CONFLICT (provider_id, jurisdiction) DO UPDATE
SET
  discovery_class = 'producer',
  classification_evidence = 'class',
  source_table = 'manual_exception',
  source_record_id = 'c5f1e44f-8f30-4104-a49b-7ca721ad75ad',
  policy_version = 'ins-thunderstorm-001a-r4.1',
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
  'ins-thunderstorm-001a-r4.1'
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
  policy_version = 'ins-thunderstorm-001a-r4.1',
  projected_at = now();
