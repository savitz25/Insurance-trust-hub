-- INS-THUNDERSTORM-001A-R4 preflight
-- Status: NOT APPLIED. NOT AUTHORIZED. Read-only selects. No schema change. No row writes.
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
-- Policy version: ins-thunderstorm-001a-r4.1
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

SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'dfs_producers'
  AND column_name IN ('license_class', 'lines_of_authority')
ORDER BY column_name;

SELECT
  count(*) AS florida_promotion_memberships,
  count(DISTINCT dpp.provider_id) AS florida_distinct_providers,
  count(*) FILTER (
    WHERE EXISTS (
      SELECT 1
      FROM unnest(dp.lines_of_authority) AS term
      WHERE upper(btrim(term)) = 'AGENCY LICENSE'
    )
  ) AS florida_agency_membership_preview
FROM public.dfs_producers AS dp
JOIN public.dfs_provider_promotions AS dpp
  ON dpp.producer_id = dp.id;

SELECT
  count(*) AS texas_promotion_memberships,
  count(DISTINCT tpp.provider_id) AS texas_distinct_providers,
  count(*) FILTER (
    WHERE EXISTS (
      SELECT 1
      FROM unnest(tp.license_types) AS term
      WHERE upper(btrim(term)) IN (
        'GENERAL LINES AGENCY',
        'LIFE AGENCY',
        'PERS LINES PROP AND CAS AGENCY',
        'COUNTY MUTUAL AGENCY'
      )
    )
  ) AS texas_agency_membership_preview
FROM public.tdi_producers AS tp
JOIN public.tdi_provider_promotions AS tpp
  ON tpp.producer_id = tp.id;

SELECT
  count(*) AS nevada_promotion_memberships,
  count(DISTINCT npp.provider_id) AS nevada_distinct_providers
FROM public.nv_producers AS np
JOIN public.nv_provider_promotions AS npp
  ON npp.producer_id = np.id;

SELECT
  count(*) AS ohio_promotion_memberships,
  count(DISTINCT opp.provider_id) AS ohio_distinct_providers,
  count(*) FILTER (
    WHERE EXISTS (
      SELECT 1
      FROM unnest(op.license_types) AS term
      WHERE upper(term) LIKE '%MAJOR LINES%'
    )
  ) AS ohio_agency_membership_preview
FROM public.odi_producers AS op
JOIN public.odi_provider_promotions AS opp
  ON opp.producer_id = op.id;

SELECT
  count(*) AS mississippi_promotion_memberships,
  count(DISTINCT mpp.provider_id) AS mississippi_distinct_providers
FROM public.ms_producers AS mp
JOIN public.ms_provider_promotions AS mpp
  ON mpp.producer_id = mp.id;

SELECT
  count(*) AS vermont_promotion_memberships,
  count(DISTINCT vpp.provider_id) AS vermont_distinct_providers
FROM public.vt_producers AS vp
JOIN public.vt_provider_promotions AS vpp
  ON vpp.producer_id = vp.id;

SELECT
  p.id,
  p.states_licensed,
  cardinality(p.states_licensed) AS licensed_state_slots
FROM public.providers AS p
WHERE p.id IN (
  'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid,
  'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
  '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
)
ORDER BY p.id;

SELECT
  count(*) FILTER (WHERE dpp.provider_id IS NULL) AS verified_fl_without_promotion,
  count(*) FILTER (WHERE dpp.provider_id IS NOT NULL) AS verified_fl_with_promotion,
  count(DISTINCT p.id) AS verified_fl_distinct_providers
FROM public.providers AS p
LEFT JOIN public.dfs_provider_promotions AS dpp
  ON dpp.provider_id = p.id
WHERE p.verified = true
  AND p.states_licensed @> ARRAY['FL']::text[];

SELECT
  count(*) AS promotions,
  count(*) FILTER (
    WHERE srl.source_record_id = dpp.producer_id::text
  ) AS source_record_id_is_dfs_producers_row,
  count(DISTINCT dpp.provider_id) AS distinct_providers
FROM public.dfs_provider_promotions AS dpp
JOIN public.dfs_producers AS dp
  ON dp.id = dpp.producer_id
LEFT JOIN public.source_record_links AS srl
  ON srl.source_table = 'dfs_producers'
 AND srl.source_record_id = dpp.producer_id::text;
