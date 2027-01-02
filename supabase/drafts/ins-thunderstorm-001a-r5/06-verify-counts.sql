-- INS-THUNDERSTORM-001A-R5 post-backfill verification
-- Status: NOT APPLIED. NOT AUTHORIZED. Read only.
-- Membership counts are the gate. Distinct provider counts are reported and are not forced.
-- Manual holds are not part of held records: 9.
-- If gate_failures returns a row, stop. Do not change source rows. Do not turn the feature flag on.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.

SELECT
  count(*) FILTER (WHERE jurisdiction = 'FL' AND discovery_class = 'agency') AS florida_agencies,
  count(DISTINCT provider_id) FILTER (WHERE jurisdiction = 'FL' AND discovery_class = 'agency') AS florida_agency_providers,
  count(*) FILTER (WHERE jurisdiction = 'TX' AND discovery_class = 'agency') AS texas_agencies,
  count(DISTINCT provider_id) FILTER (WHERE jurisdiction = 'TX' AND discovery_class = 'agency') AS texas_agency_providers,
  count(*) FILTER (WHERE jurisdiction = 'NV' AND discovery_class = 'agency') AS nevada_agencies,
  count(DISTINCT provider_id) FILTER (WHERE jurisdiction = 'NV' AND discovery_class = 'agency') AS nevada_agency_providers,
  count(*) FILTER (WHERE jurisdiction = 'OH' AND discovery_class = 'agency') AS ohio_agencies,
  count(DISTINCT provider_id) FILTER (WHERE jurisdiction = 'OH' AND discovery_class = 'agency') AS ohio_agency_providers,
  count(*) FILTER (WHERE discovery_class = 'agency') AS eligible_agency_memberships,
  count(DISTINCT provider_id) FILTER (WHERE discovery_class = 'agency') AS eligible_agency_providers,
  count(*) FILTER (WHERE discovery_class = 'title') AS title_memberships,
  count(*) FILTER (WHERE discovery_class = 'excluded') AS excluded_memberships,
  count(*) FILTER (
    WHERE discovery_class = 'held'
      AND jurisdiction IN ('FL', 'TX', 'NV', 'OH')
      AND provider_id NOT IN (
        'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
        '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
      )
  ) AS held_census,
  count(*) FILTER (WHERE jurisdiction = 'MS' AND discovery_class = 'producer') AS mississippi_producers,
  count(*) FILTER (WHERE jurisdiction = 'VT' AND discovery_class = 'producer') AS vermont_producers
FROM public.provider_discovery_membership;

-- Expected: 58638, 41202, 16742, 4269, 120851, 4044, 44112, held records: 9, 815, 40, 855.
-- An empty result means the membership gate passed.
SELECT florida_agencies, texas_agencies, nevada_agencies, ohio_agencies,
       eligible_agency_memberships, title_memberships, excluded_memberships,
       held_census, mississippi_producers, vermont_producers
FROM (
  SELECT
    count(*) FILTER (WHERE jurisdiction = 'FL' AND discovery_class = 'agency') AS florida_agencies,
    count(*) FILTER (WHERE jurisdiction = 'TX' AND discovery_class = 'agency') AS texas_agencies,
    count(*) FILTER (WHERE jurisdiction = 'NV' AND discovery_class = 'agency') AS nevada_agencies,
    count(*) FILTER (WHERE jurisdiction = 'OH' AND discovery_class = 'agency') AS ohio_agencies,
    count(*) FILTER (WHERE discovery_class = 'agency') AS eligible_agency_memberships,
    count(*) FILTER (WHERE discovery_class = 'title') AS title_memberships,
    count(*) FILTER (WHERE discovery_class = 'excluded') AS excluded_memberships,
    count(*) FILTER (
      WHERE discovery_class = 'held'
        AND jurisdiction IN ('FL', 'TX', 'NV', 'OH')
        AND provider_id NOT IN (
          'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
          '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
        )
    ) AS held_census,
    count(*) FILTER (WHERE jurisdiction = 'MS' AND discovery_class = 'producer') AS mississippi_producers,
    count(*) FILTER (WHERE jurisdiction = 'VT' AND discovery_class = 'producer') AS vermont_producers
  FROM public.provider_discovery_membership
) AS counts
WHERE florida_agencies IS DISTINCT FROM 58638
   OR texas_agencies IS DISTINCT FROM 41202
   OR nevada_agencies IS DISTINCT FROM 16742
   OR ohio_agencies IS DISTINCT FROM 4269
   OR eligible_agency_memberships IS DISTINCT FROM 120851
   OR title_memberships IS DISTINCT FROM 4044
   OR excluded_memberships IS DISTINCT FROM 44112
   OR held_census IS DISTINCT FROM 9
   OR mississippi_producers IS DISTINCT FROM 815
   OR vermont_producers IS DISTINCT FROM 40
   OR mississippi_producers + vermont_producers IS DISTINCT FROM 855;

SELECT provider_id, jurisdiction, discovery_class, source_table
FROM public.provider_discovery_membership
WHERE provider_id IN (
  'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
  'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
  '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
)
ORDER BY provider_id, jurisdiction;

-- A returned row means stop. Unverified providers are not public directory agencies.
SELECT m.provider_id, m.jurisdiction
FROM public.provider_discovery_membership AS m
JOIN public.providers AS p ON p.id = m.provider_id
WHERE m.discovery_class = 'agency'
  AND p.verified IS DISTINCT FROM true;

-- A returned row means stop. A non-manual membership needs its promotion bridge.
SELECT m.provider_id, m.jurisdiction
FROM public.provider_discovery_membership AS m
WHERE m.source_table IS DISTINCT FROM 'manual_exception'
  AND m.jurisdiction = 'FL'
  AND NOT EXISTS (
    SELECT 1 FROM public.dfs_provider_promotions AS bridge WHERE bridge.provider_id = m.provider_id
  )
UNION ALL
SELECT m.provider_id, m.jurisdiction
FROM public.provider_discovery_membership AS m
WHERE m.source_table IS DISTINCT FROM 'manual_exception'
  AND m.jurisdiction = 'TX'
  AND NOT EXISTS (
    SELECT 1 FROM public.tdi_provider_promotions AS bridge WHERE bridge.provider_id = m.provider_id
  )
UNION ALL
SELECT m.provider_id, m.jurisdiction
FROM public.provider_discovery_membership AS m
WHERE m.source_table IS DISTINCT FROM 'manual_exception'
  AND m.jurisdiction = 'NV'
  AND NOT EXISTS (
    SELECT 1 FROM public.nv_provider_promotions AS bridge WHERE bridge.provider_id = m.provider_id
  )
UNION ALL
SELECT m.provider_id, m.jurisdiction
FROM public.provider_discovery_membership AS m
WHERE m.source_table IS DISTINCT FROM 'manual_exception'
  AND m.jurisdiction = 'OH'
  AND NOT EXISTS (
    SELECT 1 FROM public.odi_provider_promotions AS bridge WHERE bridge.provider_id = m.provider_id
  )
UNION ALL
SELECT m.provider_id, m.jurisdiction
FROM public.provider_discovery_membership AS m
WHERE m.source_table IS DISTINCT FROM 'manual_exception'
  AND m.jurisdiction = 'MS'
  AND NOT EXISTS (
    SELECT 1 FROM public.ms_provider_promotions AS bridge WHERE bridge.provider_id = m.provider_id
  )
UNION ALL
SELECT m.provider_id, m.jurisdiction
FROM public.provider_discovery_membership AS m
WHERE m.source_table IS DISTINCT FROM 'manual_exception'
  AND m.jurisdiction = 'VT'
  AND NOT EXISTS (
    SELECT 1 FROM public.vt_provider_promotions AS bridge WHERE bridge.provider_id = m.provider_id
  );

-- A returned row means stop. An approved state on a manual hold has no held membership.
SELECT p.id, p.states_licensed
FROM public.providers AS p
WHERE p.id IN (
  'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
  '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
)
  AND EXISTS (
    SELECT 1
    FROM unnest(coalesce(p.states_licensed, ARRAY[]::text[])) AS state_code
    WHERE state_code IN ('FL', 'TX', 'NV', 'OH', 'MS', 'VT')
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.provider_discovery_membership AS m
    WHERE m.provider_id = p.id
      AND m.discovery_class = 'held'
      AND m.source_table = 'manual_exception'
  );
