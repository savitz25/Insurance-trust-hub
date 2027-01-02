-- INS-THUNDERSTORM-001A-R5 post-backfill verification
-- Status: NOT APPLIED. NOT AUTHORIZED.
-- Membership counts are the gate. Distinct provider counts are reported and are not forced.
-- Manual holds are not part of held records: 9.
-- Every jurisdiction and class must match the classifier. Aggregate totals cannot hide a swap.
-- Every approved state and class cell is an absolute stop, including title, excluded,
-- held, and unresolved. Changing a source row to force a count is not allowed.
-- The absolute cells below stop on the issued numbers.
-- The last statement stamps counts_verified_at only when every gate is empty.
-- It does not change provider rows.
-- If a gate returns a row, stop. Do not change source rows. Do not turn the feature flag on.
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
    count(*) FILTER (WHERE jurisdiction = 'FL' AND discovery_class = 'title') AS florida_title,
    count(*) FILTER (WHERE jurisdiction = 'FL' AND discovery_class = 'excluded') AS florida_excluded,
    count(*) FILTER (WHERE jurisdiction = 'FL' AND discovery_class = 'held') AS florida_held,
    count(*) FILTER (WHERE jurisdiction = 'TX' AND discovery_class = 'title') AS texas_title,
    count(*) FILTER (WHERE jurisdiction = 'TX' AND discovery_class = 'excluded') AS texas_excluded,
    count(*) FILTER (WHERE jurisdiction = 'TX' AND discovery_class = 'held') AS texas_held,
    count(*) FILTER (WHERE jurisdiction = 'NV' AND discovery_class = 'title') AS nevada_title,
    count(*) FILTER (WHERE jurisdiction = 'NV' AND discovery_class = 'excluded') AS nevada_excluded,
    count(*) FILTER (WHERE jurisdiction = 'NV' AND discovery_class = 'held') AS nevada_held,
    count(*) FILTER (WHERE jurisdiction = 'OH' AND discovery_class = 'title') AS ohio_title,
    count(*) FILTER (WHERE jurisdiction = 'OH' AND discovery_class = 'excluded') AS ohio_excluded,
    count(*) FILTER (WHERE jurisdiction = 'OH' AND discovery_class = 'held') AS ohio_held,
    count(*) FILTER (WHERE discovery_class = 'unresolved') AS unresolved_memberships,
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
   OR florida_title IS DISTINCT FROM 2639
   OR florida_excluded IS DISTINCT FROM 36768
   OR florida_held IS DISTINCT FROM 1
   OR texas_title IS DISTINCT FROM 830
   OR texas_excluded IS DISTINCT FROM 5435
   OR texas_held IS DISTINCT FROM 0
   OR nevada_title IS DISTINCT FROM 127
   OR nevada_excluded IS DISTINCT FROM 1377
   OR nevada_held IS DISTINCT FROM 1
   OR ohio_title IS DISTINCT FROM 448
   OR ohio_excluded IS DISTINCT FROM 532
   OR ohio_held IS DISTINCT FROM 7
   OR unresolved_memberships IS DISTINCT FROM 0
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
WHERE p.verified IS DISTINCT FROM true;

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

-- Per-state, per-class parity. A returned row means stop.
-- The three manual ids are excluded on both sides because their class is an approved override.
WITH classified AS (
  SELECT p.id AS provider_id, 'FL'::text AS jurisdiction,
         public.r5_discovery_class('FL', dp.lines_of_authority, ARRAY[]::text[], NULL) AS discovery_class
  FROM public.providers AS p
  JOIN public.dfs_provider_promotions AS dpp ON dpp.provider_id = p.id
  JOIN public.dfs_producers AS dp ON dp.id = dpp.producer_id
  WHERE p.verified IS TRUE AND p.id NOT IN (
    'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
    'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
    '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
  )
  UNION ALL
  SELECT p.id, 'TX', public.r5_discovery_class('TX', tp.license_types, tp.qualifications, NULL)
  FROM public.providers AS p
  JOIN public.tdi_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.tdi_producers AS tp ON tp.id = bridge.producer_id
  WHERE p.verified IS TRUE AND p.id NOT IN (
    'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
    'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
    '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
  )
  UNION ALL
  SELECT p.id, 'NV', public.r5_discovery_class('NV', np.license_types, np.qualifications, np.firm_license_type)
  FROM public.providers AS p
  JOIN public.nv_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.nv_producers AS np ON np.id = bridge.producer_id
  WHERE p.verified IS TRUE AND p.id NOT IN (
    'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
    'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
    '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
  )
  UNION ALL
  SELECT p.id, 'OH', public.r5_discovery_class('OH', op.license_types, op.qualifications, NULL)
  FROM public.providers AS p
  JOIN public.odi_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.odi_producers AS op ON op.id = bridge.producer_id
  WHERE p.verified IS TRUE AND p.id NOT IN (
    'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
    'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
    '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
  )
  UNION ALL
  SELECT p.id, 'MS', public.r5_discovery_class('MS', mp.license_types, mp.qualifications, NULL)
  FROM public.providers AS p
  JOIN public.ms_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.ms_producers AS mp ON mp.id = bridge.producer_id
  WHERE p.verified IS TRUE AND p.id NOT IN (
    'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
    'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
    '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
  )
  UNION ALL
  SELECT p.id, 'VT', public.r5_discovery_class('VT', vp.license_types, vp.qualifications, NULL)
  FROM public.providers AS p
  JOIN public.vt_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.vt_producers AS vp ON vp.id = bridge.producer_id
  WHERE p.verified IS TRUE AND p.id NOT IN (
    'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
    'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
    '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
  )
),
expected_class AS (
  SELECT jurisdiction, discovery_class, count(*) AS memberships
  FROM classified
  GROUP BY jurisdiction, discovery_class
),
stored_class AS (
  SELECT jurisdiction, discovery_class, count(*) AS memberships
  FROM public.provider_discovery_membership
  WHERE provider_id NOT IN (
    'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
    'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
    '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
  )
  GROUP BY jurisdiction, discovery_class
)
SELECT
  coalesce(expected_class.jurisdiction, stored_class.jurisdiction) AS jurisdiction,
  coalesce(expected_class.discovery_class, stored_class.discovery_class) AS discovery_class,
  expected_class.memberships AS expected_memberships,
  stored_class.memberships AS stored_memberships
FROM expected_class
FULL OUTER JOIN stored_class
  ON stored_class.jurisdiction = expected_class.jurisdiction
 AND stored_class.discovery_class = expected_class.discovery_class
WHERE expected_class.memberships IS DISTINCT FROM stored_class.memberships;

-- Stamp counts_verified_at only when every absolute cell, the classifier parity,
-- unverified memberships of any class, source linkage, and the in-scope hold stop are empty.
-- This stamp is not activation. Final verification runs after refresh is installed.
UPDATE public.provider_discovery_projection_status AS status
SET counts_verified_at = now()
WHERE status.id = 1
  AND status.policy_version = 'ins-thunderstorm-001a-r6'
  AND status.backfill_completed_at IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM (
      SELECT
        count(*) FILTER (WHERE jurisdiction = 'FL' AND discovery_class = 'agency') AS florida_agencies,
        count(*) FILTER (WHERE jurisdiction = 'TX' AND discovery_class = 'agency') AS texas_agencies,
        count(*) FILTER (WHERE jurisdiction = 'NV' AND discovery_class = 'agency') AS nevada_agencies,
        count(*) FILTER (WHERE jurisdiction = 'OH' AND discovery_class = 'agency') AS ohio_agencies,
        count(*) FILTER (WHERE jurisdiction = 'FL' AND discovery_class = 'title') AS florida_title,
        count(*) FILTER (WHERE jurisdiction = 'FL' AND discovery_class = 'excluded') AS florida_excluded,
        count(*) FILTER (WHERE jurisdiction = 'FL' AND discovery_class = 'held') AS florida_held,
        count(*) FILTER (WHERE jurisdiction = 'TX' AND discovery_class = 'title') AS texas_title,
        count(*) FILTER (WHERE jurisdiction = 'TX' AND discovery_class = 'excluded') AS texas_excluded,
        count(*) FILTER (WHERE jurisdiction = 'TX' AND discovery_class = 'held') AS texas_held,
        count(*) FILTER (WHERE jurisdiction = 'NV' AND discovery_class = 'title') AS nevada_title,
        count(*) FILTER (WHERE jurisdiction = 'NV' AND discovery_class = 'excluded') AS nevada_excluded,
        count(*) FILTER (WHERE jurisdiction = 'NV' AND discovery_class = 'held') AS nevada_held,
        count(*) FILTER (WHERE jurisdiction = 'OH' AND discovery_class = 'title') AS ohio_title,
        count(*) FILTER (WHERE jurisdiction = 'OH' AND discovery_class = 'excluded') AS ohio_excluded,
        count(*) FILTER (WHERE jurisdiction = 'OH' AND discovery_class = 'held') AS ohio_held,
        count(*) FILTER (WHERE discovery_class = 'unresolved') AS unresolved_memberships,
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
    WHERE counts.florida_agencies IS DISTINCT FROM 58638
       OR counts.texas_agencies IS DISTINCT FROM 41202
       OR counts.nevada_agencies IS DISTINCT FROM 16742
       OR counts.ohio_agencies IS DISTINCT FROM 4269
       OR counts.florida_title IS DISTINCT FROM 2639
       OR counts.florida_excluded IS DISTINCT FROM 36768
       OR counts.florida_held IS DISTINCT FROM 1
       OR counts.texas_title IS DISTINCT FROM 830
       OR counts.texas_excluded IS DISTINCT FROM 5435
       OR counts.texas_held IS DISTINCT FROM 0
       OR counts.nevada_title IS DISTINCT FROM 127
       OR counts.nevada_excluded IS DISTINCT FROM 1377
       OR counts.nevada_held IS DISTINCT FROM 1
       OR counts.ohio_title IS DISTINCT FROM 448
       OR counts.ohio_excluded IS DISTINCT FROM 532
       OR counts.ohio_held IS DISTINCT FROM 7
       OR counts.unresolved_memberships IS DISTINCT FROM 0
       OR counts.eligible_agency_memberships IS DISTINCT FROM 120851
       OR counts.title_memberships IS DISTINCT FROM 4044
       OR counts.excluded_memberships IS DISTINCT FROM 44112
       OR counts.held_census IS DISTINCT FROM 9
       OR counts.mississippi_producers IS DISTINCT FROM 815
       OR counts.vermont_producers IS DISTINCT FROM 40
       OR counts.mississippi_producers + counts.vermont_producers IS DISTINCT FROM 855
  )
  AND NOT EXISTS (
    SELECT 1
    FROM (
      SELECT jurisdiction, discovery_class, count(*) AS memberships
      FROM (
        SELECT 'FL'::text AS jurisdiction,
               public.r5_discovery_class('FL', dp.lines_of_authority, ARRAY[]::text[], NULL) AS discovery_class
        FROM public.providers AS p
        JOIN public.dfs_provider_promotions AS dpp ON dpp.provider_id = p.id
        JOIN public.dfs_producers AS dp ON dp.id = dpp.producer_id
        WHERE p.verified IS TRUE AND p.id NOT IN (
          'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
          'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
          '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
        )
        UNION ALL
        SELECT 'TX', public.r5_discovery_class('TX', tp.license_types, tp.qualifications, NULL)
        FROM public.providers AS p
        JOIN public.tdi_provider_promotions AS bridge ON bridge.provider_id = p.id
        JOIN public.tdi_producers AS tp ON tp.id = bridge.producer_id
        WHERE p.verified IS TRUE AND p.id NOT IN (
          'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
          'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
          '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
        )
        UNION ALL
        SELECT 'NV', public.r5_discovery_class('NV', np.license_types, np.qualifications, np.firm_license_type)
        FROM public.providers AS p
        JOIN public.nv_provider_promotions AS bridge ON bridge.provider_id = p.id
        JOIN public.nv_producers AS np ON np.id = bridge.producer_id
        WHERE p.verified IS TRUE AND p.id NOT IN (
          'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
          'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
          '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
        )
        UNION ALL
        SELECT 'OH', public.r5_discovery_class('OH', op.license_types, op.qualifications, NULL)
        FROM public.providers AS p
        JOIN public.odi_provider_promotions AS bridge ON bridge.provider_id = p.id
        JOIN public.odi_producers AS op ON op.id = bridge.producer_id
        WHERE p.verified IS TRUE AND p.id NOT IN (
          'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
          'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
          '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
        )
        UNION ALL
        SELECT 'MS', public.r5_discovery_class('MS', mp.license_types, mp.qualifications, NULL)
        FROM public.providers AS p
        JOIN public.ms_provider_promotions AS bridge ON bridge.provider_id = p.id
        JOIN public.ms_producers AS mp ON mp.id = bridge.producer_id
        WHERE p.verified IS TRUE AND p.id NOT IN (
          'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
          'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
          '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
        )
        UNION ALL
        SELECT 'VT', public.r5_discovery_class('VT', vp.license_types, vp.qualifications, NULL)
        FROM public.providers AS p
        JOIN public.vt_provider_promotions AS bridge ON bridge.provider_id = p.id
        JOIN public.vt_producers AS vp ON vp.id = bridge.producer_id
        WHERE p.verified IS TRUE AND p.id NOT IN (
          'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
          'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
          '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
        )
      ) AS classified_rows
      GROUP BY jurisdiction, discovery_class
    ) AS expected_class
    FULL OUTER JOIN (
      SELECT jurisdiction, discovery_class, count(*) AS memberships
      FROM public.provider_discovery_membership
      WHERE provider_id NOT IN (
        'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
        'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
        '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
      )
      GROUP BY jurisdiction, discovery_class
    ) AS stored_class
      ON stored_class.jurisdiction = expected_class.jurisdiction
     AND stored_class.discovery_class = expected_class.discovery_class
    WHERE expected_class.memberships IS DISTINCT FROM stored_class.memberships
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.provider_discovery_membership AS m
    JOIN public.providers AS p ON p.id = m.provider_id
    WHERE p.verified IS DISTINCT FROM true
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.provider_discovery_membership AS m
    WHERE m.source_table IS DISTINCT FROM 'manual_exception'
      AND (
        (m.jurisdiction = 'FL' AND NOT EXISTS (
          SELECT 1 FROM public.dfs_provider_promotions AS bridge WHERE bridge.provider_id = m.provider_id
        ))
        OR (m.jurisdiction = 'TX' AND NOT EXISTS (
          SELECT 1 FROM public.tdi_provider_promotions AS bridge WHERE bridge.provider_id = m.provider_id
        ))
        OR (m.jurisdiction = 'NV' AND NOT EXISTS (
          SELECT 1 FROM public.nv_provider_promotions AS bridge WHERE bridge.provider_id = m.provider_id
        ))
        OR (m.jurisdiction = 'OH' AND NOT EXISTS (
          SELECT 1 FROM public.odi_provider_promotions AS bridge WHERE bridge.provider_id = m.provider_id
        ))
        OR (m.jurisdiction = 'MS' AND NOT EXISTS (
          SELECT 1 FROM public.ms_provider_promotions AS bridge WHERE bridge.provider_id = m.provider_id
        ))
        OR (m.jurisdiction = 'VT' AND NOT EXISTS (
          SELECT 1 FROM public.vt_provider_promotions AS bridge WHERE bridge.provider_id = m.provider_id
        ))
      )
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.provider_discovery_membership AS m
    WHERE m.jurisdiction = 'FL'
      AND m.source_table IS DISTINCT FROM 'manual_exception'
      AND (
        m.source_table IS DISTINCT FROM 'dfs_producers'
        OR NOT EXISTS (
          SELECT 1
          FROM public.dfs_provider_promotions AS bridge
          JOIN public.dfs_producers AS producer ON producer.id = bridge.producer_id
          WHERE bridge.provider_id = m.provider_id
            AND producer.id::text = m.source_record_id
        )
      )
    UNION ALL
    SELECT 1
    FROM public.provider_discovery_membership AS m
    WHERE m.jurisdiction = 'TX'
      AND m.source_table IS DISTINCT FROM 'manual_exception'
      AND (
        m.source_table IS DISTINCT FROM 'tdi_producers'
        OR NOT EXISTS (
          SELECT 1
          FROM public.tdi_provider_promotions AS bridge
          JOIN public.tdi_producers AS producer ON producer.id = bridge.producer_id
          WHERE bridge.provider_id = m.provider_id
            AND producer.id::text = m.source_record_id
        )
      )
    UNION ALL
    SELECT 1
    FROM public.provider_discovery_membership AS m
    WHERE m.jurisdiction = 'NV'
      AND m.source_table IS DISTINCT FROM 'manual_exception'
      AND (
        m.source_table IS DISTINCT FROM 'nv_producers'
        OR NOT EXISTS (
          SELECT 1
          FROM public.nv_provider_promotions AS bridge
          JOIN public.nv_producers AS producer ON producer.id = bridge.producer_id
          WHERE bridge.provider_id = m.provider_id
            AND producer.id::text = m.source_record_id
        )
      )
    UNION ALL
    SELECT 1
    FROM public.provider_discovery_membership AS m
    WHERE m.jurisdiction = 'OH'
      AND m.source_table IS DISTINCT FROM 'manual_exception'
      AND (
        m.source_table IS DISTINCT FROM 'odi_producers'
        OR NOT EXISTS (
          SELECT 1
          FROM public.odi_provider_promotions AS bridge
          JOIN public.odi_producers AS producer ON producer.id = bridge.producer_id
          WHERE bridge.provider_id = m.provider_id
            AND producer.id::text = m.source_record_id
        )
      )
    UNION ALL
    SELECT 1
    FROM public.provider_discovery_membership AS m
    WHERE m.jurisdiction = 'MS'
      AND m.source_table IS DISTINCT FROM 'manual_exception'
      AND (
        m.source_table IS DISTINCT FROM 'ms_producers'
        OR NOT EXISTS (
          SELECT 1
          FROM public.ms_provider_promotions AS bridge
          JOIN public.ms_producers AS producer ON producer.id = bridge.producer_id
          WHERE bridge.provider_id = m.provider_id
            AND producer.id::text = m.source_record_id
        )
      )
    UNION ALL
    SELECT 1
    FROM public.provider_discovery_membership AS m
    WHERE m.jurisdiction = 'VT'
      AND m.source_table IS DISTINCT FROM 'manual_exception'
      AND (
        m.source_table IS DISTINCT FROM 'vt_producers'
        OR NOT EXISTS (
          SELECT 1
          FROM public.vt_provider_promotions AS bridge
          JOIN public.vt_producers AS producer ON producer.id = bridge.producer_id
          WHERE bridge.provider_id = m.provider_id
            AND producer.id::text = m.source_record_id
        )
      )
  )
  AND NOT EXISTS (
    SELECT 1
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
      )
  );
