-- INS-THUNDERSTORM-001A-R3 preflight
-- Status: NOT AUTHORIZED for execution against production from this candidate.
-- Read-only selects. No schema change. No row writes. No index build.
-- The column definitions and rollback are in INS-THUNDERSTORM-001A-READ-MODEL.md.
-- These selects only label linkage for a later discovery_class projection. They do not write discovery_class.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.
-- Do not name-join. Do not fuzzy-match. Do not re-import.
-- Florida source_record_id is the dfs_producers row id through dfs_provider_promotions.
-- It is not an individual dfs_license_raw row. Do not select a raw-import row.
-- For this validated population, dfs_producers.lines_of_authority is the business license class.
-- loa_observations.official_text is not class evidence.
-- Public providers.license_info.licenses[].type is flattened text and is not the class source.
-- Do not classify through provider_entity_bridges, NPN, a natural key, or a name.
-- Ohio class is odi_producers.license_types and qualifications through odi_provider_promotions.
-- Nevada class is nv_producers.firm_license_type, license_types, and qualifications through nv_provider_promotions.
-- The first Nevada qualification entry repeats the firm license type. It is not a product line.
-- Authoritative expected projection results. This file does not compute them.
-- eligible agencies: 120851
-- title records: 4044
-- excluded records: 44112
-- held records: 9
-- Mississippi and Vermont producer records preserved separately: 855
-- Title Direct Operations and Non-Resident Title Plant are excluded, not title.
-- Eligible agency memberships by jurisdiction: Florida 58638, Texas 41202, Nevada 16742, Ohio 4269.
-- Mississippi producer memberships: 815. Vermont producer memberships: 40.
-- The projection grain is provider plus jurisdiction, not one providers.discovery_class column.
-- Executable files live under supabase/drafts/ins-thunderstorm-001a-r4/. They are NOT APPLIED.
-- Do not place those files under a migrations directory.
-- One Texas manual record stays out of automatic classification. Do not invent its id.

-- 1. Staging has the Florida class array and no separate license_class column.
SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'dfs_producers'
  AND column_name IN ('license_class', 'lines_of_authority')
ORDER BY column_name;

-- 2. Promotion-bridge coverage for verified Florida providers.
--    Uses the existing states_licensed GIN index. No JSON or.
SELECT
  count(*) FILTER (WHERE dpp.provider_id IS NULL) AS verified_fl_without_promotion,
  count(*) FILTER (WHERE dpp.provider_id IS NOT NULL) AS verified_fl_with_promotion
FROM public.providers AS p
LEFT JOIN public.dfs_provider_promotions AS dpp
  ON dpp.provider_id = p.id
WHERE p.verified = true
  AND p.states_licensed @> ARRAY['FL']::text[];

-- 3. Authoritative Florida link: source_record_id = dfs_producers.id via the promotion.
--    Count coverage. Do not pick a raw row. Do not read dfs_license_raw.
SELECT
  count(*) AS promotions,
  count(*) FILTER (
    WHERE srl.source_record_id = dpp.producer_id::text
  ) AS source_record_id_is_dfs_producers_row,
  count(*) FILTER (WHERE srl.id IS NULL) AS promotion_without_producer_row_link
FROM public.dfs_provider_promotions AS dpp
JOIN public.dfs_producers AS dp
  ON dp.id = dpp.producer_id
LEFT JOIN public.source_record_links AS srl
  ON srl.source_table = 'dfs_producers'
 AND srl.source_record_id = dpp.producer_id::text;

-- 4. Florida source links whose id is not a dfs_producers row. Report only.
SELECT count(*) AS source_links_not_dfs_producers_row_id
FROM public.source_record_links AS srl
WHERE srl.source_table = 'dfs_producers'
  AND NOT EXISTS (
    SELECT 1
    FROM public.dfs_producers AS dp
    WHERE dp.id::text = srl.source_record_id
  );

-- 5. Exact license key collisions on dfs_producers. Whitespace removed. Punctuation kept.
--    Report the key. Do not select an entity.
SELECT
  upper(regexp_replace(dp.license_number, '\s+', '', 'g')) AS exact_key,
  count(*) AS producer_rows
FROM public.dfs_producers AS dp
GROUP BY 1
HAVING count(*) > 1;

-- 6. Punctuation-stripped forms that collide while the preserving keys differ.
--    Do not select a row.
SELECT
  upper(regexp_replace(dp.license_number, '[^A-Za-z0-9]', '', 'g')) AS compact_key,
  count(DISTINCT upper(regexp_replace(dp.license_number, '\s+', '', 'g'))) AS distinct_exact_keys
FROM public.dfs_producers AS dp
GROUP BY 1
HAVING count(DISTINCT upper(regexp_replace(dp.license_number, '\s+', '', 'g'))) > 1;

-- 7. Displayed license numbers shared by an individual and a business. Do not join on the number.
SELECT
  dp.license_number,
  count(*) AS producer_rows,
  count(DISTINCT dp.entity_type) AS entity_types
FROM public.dfs_producers AS dp
GROUP BY dp.license_number
HAVING count(DISTINCT dp.entity_type) > 1;

-- 8. Distinct staged Florida class terms. This is the class vocabulary, not a noindex list.
SELECT term, count(*) AS producers
FROM (
  SELECT unnest(lines_of_authority) AS term
  FROM public.dfs_producers
) AS terms
GROUP BY term
ORDER BY producers DESC;

-- 9. Ohio staged class coverage through the promotion bridge. Do not re-import.
SELECT
  count(*) AS promoted_ohio,
  count(*) FILTER (
    WHERE cardinality(op.license_types) > 0
       OR cardinality(op.qualifications) > 0
  ) AS staged_class_present,
  count(*) FILTER (
    WHERE cardinality(op.license_types) = 0
      AND cardinality(op.qualifications) = 0
  ) AS staged_class_absent,
  count(*) FILTER (
    WHERE EXISTS (
      SELECT 1
      FROM unnest(op.license_types || op.qualifications) AS term
      WHERE term LIKE '%;%'
    )
  ) AS semicolon_combined_tokens
FROM public.odi_producers AS op
JOIN public.odi_provider_promotions AS opp
  ON opp.producer_id = op.id;

-- 10. Nevada staged class coverage. The first qualification is the firm license type.
SELECT
  count(*) AS promoted_nevada,
  count(*) FILTER (WHERE btrim(np.firm_license_type) <> '') AS firm_license_type_present,
  count(*) FILTER (WHERE cardinality(np.qualifications) > 1) AS product_qualification_present,
  count(*) FILTER (WHERE cardinality(np.qualifications) <= 1) AS firm_type_only_or_empty
FROM public.nv_producers AS np
JOIN public.nv_provider_promotions AS npp
  ON npp.producer_id = np.id;
