-- INS-THUNDERSTORM-001A-R5 preflight
-- Status: NOT APPLIED. NOT AUTHORIZED. Read-only selects. No schema change. No row writes.
-- Run 00-production-census.sql first when the function does not exist yet.
-- Run this file after 02-ddl.sql has created public.r5_discovery_class.
-- The function is the same classifier the backfill calls. These joins are the same
-- published-provider grain: public.providers through the state promotion bridge.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.
-- On SQLSTATE 55P03, stop. Do not raise lock_timeout.
-- Do not name-join. Do not fuzzy-match. Do not re-import.
-- Florida source_record_id is the dfs_producers row id through dfs_provider_promotions.
-- It is not an individual dfs_license_raw row. Do not select a raw-import row.
-- For this validated population, dfs_producers.lines_of_authority is the business license class.
-- loa_observations.official_text is not class evidence.
-- Public providers.license_info.licenses[].type is flattened text and is not the class source.
-- license_credentials is not the classification route when a promotion bridge exists.
-- Do not classify through provider_entity_bridges, NPN, a natural key, or a name.
-- Ohio class is odi_producers.license_types and qualifications through odi_provider_promotions.
-- Nevada class is nv_producers.firm_license_type, license_types, and qualifications
-- through nv_provider_promotions. The first qualification entry is the firm license type.
-- Texas class is tdi_producers.license_types through tdi_provider_promotions.
-- Title eligibility is Title Agency only. Title Direct Operations is excluded, not title.
-- Nevada title eligibility is Resident Title Agency and Non-Resident Title Agency only.
-- Non-Resident Title Plant is excluded, not title.
-- Policy version: ins-thunderstorm-001a-r6
--
-- Expected membership counts. This file does not compute a live delta and does not force them.
-- Florida agency memberships: 58638
-- Texas agency memberships: 41202
-- Nevada agency memberships: 16742
-- Ohio agency memberships: 4269
-- Eligible agency memberships: 120851
-- Title memberships: 4044
-- Excluded memberships: 44112
-- Held census inside FL/TX/NV/OH, excluding the two manual holds below: 9
-- held records: 9
-- Mississippi producer memberships: 815
-- Vermont producer memberships: 40
-- Mississippi and Vermont producer records preserved separately: 855
-- Distinct provider counts are selected below and are not forced.
-- If a preview disagrees with those membership figures, stop. Do not change source rows.
--
-- Manual holds, outside the census of 9. Jurisdictions are whatever states_licensed already stores.
-- BBS Insurance Inc: f6aaca46-793c-416c-a23e-bfd6a38213c9
-- 1ST WIN INSURANCE, LLC: 83e94abe-2ce1-42b6-8455-ac88806ed514
-- Opero / Menlo, Texas agency and Vermont producer only: c5f1e44f-8f30-4104-a49b-7ca721ad75ad

SELECT jurisdiction, discovery_class, count(*) AS memberships, count(DISTINCT provider_id) AS distinct_providers
FROM (
  SELECT
    p.id AS provider_id,
    'FL'::text AS jurisdiction,
    public.r5_discovery_class('FL', dp.lines_of_authority, ARRAY[]::text[], NULL) AS discovery_class
  FROM public.providers AS p
  JOIN public.dfs_provider_promotions AS dpp ON dpp.provider_id = p.id
  JOIN public.dfs_producers AS dp ON dp.id = dpp.producer_id
  WHERE p.verified IS TRUE
  UNION ALL
  SELECT
    p.id,
    'TX',
    public.r5_discovery_class('TX', tp.license_types, tp.qualifications, NULL)
  FROM public.providers AS p
  JOIN public.tdi_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.tdi_producers AS tp ON tp.id = bridge.producer_id
  WHERE p.verified IS TRUE
  UNION ALL
  SELECT
    p.id,
    'NV',
    public.r5_discovery_class('NV', np.license_types, np.qualifications, np.firm_license_type)
  FROM public.providers AS p
  JOIN public.nv_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.nv_producers AS np ON np.id = bridge.producer_id
  WHERE p.verified IS TRUE
  UNION ALL
  SELECT
    p.id,
    'OH',
    public.r5_discovery_class('OH', op.license_types, op.qualifications, NULL)
  FROM public.providers AS p
  JOIN public.odi_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.odi_producers AS op ON op.id = bridge.producer_id
  WHERE p.verified IS TRUE
  UNION ALL
  SELECT
    p.id,
    'MS',
    public.r5_discovery_class('MS', mp.license_types, mp.qualifications, NULL)
  FROM public.providers AS p
  JOIN public.ms_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.ms_producers AS mp ON mp.id = bridge.producer_id
  WHERE p.verified IS TRUE
  UNION ALL
  SELECT
    p.id,
    'VT',
    public.r5_discovery_class('VT', vp.license_types, vp.qualifications, NULL)
  FROM public.providers AS p
  JOIN public.vt_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.vt_producers AS vp ON vp.id = bridge.producer_id
  WHERE p.verified IS TRUE
) AS classified
GROUP BY jurisdiction, discovery_class
ORDER BY jurisdiction, discovery_class;

-- Nevada agency memberships are the NV / agency row above. Expected 16742. Do not force it.

SELECT
  p.id,
  p.name,
  p.states_licensed,
  (
    SELECT public.r5_discovery_class('TX', tp.license_types, tp.qualifications, NULL)
    FROM public.tdi_provider_promotions AS bridge
    JOIN public.tdi_producers AS tp ON tp.id = bridge.producer_id
    WHERE bridge.provider_id = p.id
  ) AS texas_source_class,
  (
    SELECT public.r5_discovery_class('VT', vp.license_types, vp.qualifications, NULL)
    FROM public.vt_provider_promotions AS bridge
    JOIN public.vt_producers AS vp ON vp.id = bridge.producer_id
    WHERE bridge.provider_id = p.id
  ) AS vermont_source_class,
  'agency'::text AS approved_texas_membership,
  'producer'::text AS approved_vermont_membership
FROM public.providers AS p
WHERE p.id = 'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid;

-- Actual jurisdictions for the two manual holds. Report states_licensed as stored.
-- Do not invent a state when the array is empty. These ids stay outside held records: 9.
SELECT
  p.id,
  p.name,
  p.states_licensed
FROM public.providers AS p
WHERE p.id IN (
  'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
  '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
)
ORDER BY p.id;

-- Published providers outside the six approved jurisdictions. These rows are not
-- classified here. Directory and hub reads for NJ, NC, and MA keep the existing
-- predicate so a partial projection cannot drop them.
SELECT state_code, count(DISTINCT p.id) AS published_providers
FROM public.providers AS p
CROSS JOIN LATERAL unnest(coalesce(p.states_licensed, ARRAY[]::text[])) AS state_code
WHERE state_code IN ('NJ', 'NC', 'MA')
GROUP BY state_code
ORDER BY state_code;

-- Approved cells. A returned row means stop.
-- Unverified providers are excluded. Title, excluded, held, and unresolved
-- cells are part of this gate.
SELECT expected.jurisdiction, expected.discovery_class,
       expected.memberships AS expected_memberships,
       coalesce(actual.memberships, 0) AS actual_memberships
FROM (
  VALUES
    ('FL', 'agency', 58638),
    ('FL', 'title', 2639),
    ('FL', 'excluded', 36768),
    ('FL', 'held', 1),
    ('FL', 'unresolved', 0),
    ('TX', 'agency', 41202),
    ('TX', 'title', 830),
    ('TX', 'excluded', 5435),
    ('TX', 'held', 0),
    ('TX', 'unresolved', 0),
    ('NV', 'agency', 16742),
    ('NV', 'title', 127),
    ('NV', 'excluded', 1377),
    ('NV', 'held', 1),
    ('NV', 'unresolved', 0),
    ('OH', 'agency', 4269),
    ('OH', 'title', 448),
    ('OH', 'excluded', 532),
    ('OH', 'held', 7),
    ('OH', 'unresolved', 0),
    ('MS', 'producer', 815),
    ('MS', 'unresolved', 0),
    ('VT', 'producer', 40),
    ('VT', 'unresolved', 0)
) AS expected(jurisdiction, discovery_class, memberships)
LEFT JOIN (
  SELECT jurisdiction, discovery_class, count(*) AS memberships
  FROM (
    SELECT 'FL'::text AS jurisdiction,
           public.r5_discovery_class('FL', dp.lines_of_authority, ARRAY[]::text[], NULL) AS discovery_class
    FROM public.providers AS p
    JOIN public.dfs_provider_promotions AS dpp ON dpp.provider_id = p.id
    JOIN public.dfs_producers AS dp ON dp.id = dpp.producer_id
    WHERE p.verified IS TRUE
    UNION ALL
    SELECT 'TX', public.r5_discovery_class('TX', tp.license_types, tp.qualifications, NULL)
    FROM public.providers AS p
    JOIN public.tdi_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.tdi_producers AS tp ON tp.id = bridge.producer_id
    WHERE p.verified IS TRUE
    UNION ALL
    SELECT 'NV', public.r5_discovery_class('NV', np.license_types, np.qualifications, np.firm_license_type)
    FROM public.providers AS p
    JOIN public.nv_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.nv_producers AS np ON np.id = bridge.producer_id
    WHERE p.verified IS TRUE
    UNION ALL
    SELECT 'OH', public.r5_discovery_class('OH', op.license_types, op.qualifications, NULL)
    FROM public.providers AS p
    JOIN public.odi_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.odi_producers AS op ON op.id = bridge.producer_id
    WHERE p.verified IS TRUE
    UNION ALL
    SELECT 'MS', public.r5_discovery_class('MS', mp.license_types, mp.qualifications, NULL)
    FROM public.providers AS p
    JOIN public.ms_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.ms_producers AS mp ON mp.id = bridge.producer_id
    WHERE p.verified IS TRUE
    UNION ALL
    SELECT 'VT', public.r5_discovery_class('VT', vp.license_types, vp.qualifications, NULL)
    FROM public.providers AS p
    JOIN public.vt_provider_promotions AS bridge ON bridge.provider_id = p.id
    JOIN public.vt_producers AS vp ON vp.id = bridge.producer_id
    WHERE p.verified IS TRUE
  ) AS classified
  GROUP BY jurisdiction, discovery_class
) AS actual USING (jurisdiction, discovery_class)
WHERE coalesce(actual.memberships, 0) IS DISTINCT FROM expected.memberships;
