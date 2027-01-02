-- INS-THUNDERSTORM-001A-R6 final verification
-- Status: NOT APPLIED. NOT AUTHORIZED.
-- Run after 10-refresh.sql has stamped refresh_installed_at.
-- Run this file with autocommit. Do not wrap it in a transaction.
-- The first update clears final_verified_at. The second stamps it only when
-- refresh is already installed and every approved cell, unresolved count,
-- unverified membership, source linkage, classifier parity, and in-scope hold
-- stop is empty. A failed gate leaves the stamp null and raises.
-- This file does not change provider rows and does not change source rows.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.
-- On SQLSTATE 55P03, stop. Do not raise lock_timeout.

UPDATE public.provider_discovery_projection_status
SET final_verified_at = NULL
WHERE id = 1
  AND policy_version = 'ins-thunderstorm-001a-r6'
  AND refresh_installed_at IS NOT NULL;
UPDATE public.provider_discovery_projection_status AS status
SET final_verified_at = now()
WHERE status.id = 1
  AND status.policy_version = 'ins-thunderstorm-001a-r6'
  AND status.backfill_completed_at IS NOT NULL
  AND status.counts_verified_at IS NOT NULL
  AND status.access_granted_at IS NOT NULL
  AND status.refresh_installed_at IS NOT NULL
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

DO $final$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.provider_discovery_projection_status
    WHERE id = 1
      AND policy_version = 'ins-thunderstorm-001a-r6'
      AND backfill_completed_at IS NOT NULL
      AND counts_verified_at IS NOT NULL
      AND access_granted_at IS NOT NULL
      AND refresh_installed_at IS NOT NULL
      AND final_verified_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'final verification failed';
  END IF;
END
$final$;