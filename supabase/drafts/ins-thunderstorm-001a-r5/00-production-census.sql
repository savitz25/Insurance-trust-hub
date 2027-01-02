-- INS-THUNDERSTORM-001A-R5 production census
-- Status: NOT APPLIED. NOT AUTHORIZED. Read-only selects. No schema change. No row writes.
-- Run this before 02-ddl.sql. It does not call a database routine and does not
-- require the membership table or any other new object.
-- The expression below is the same classifier as the DDL routine in 02-ddl.sql.
-- Policy version: ins-thunderstorm-001a-r6
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.
-- On SQLSTATE 55P03, stop. Do not raise lock_timeout.
-- Do not name-join. Do not fuzzy-match. Do not re-import.
-- Florida source linkage is dfs_producers through dfs_provider_promotions.
-- It is not an individual dfs_license_raw row.
-- Title eligibility is Title Agency only. Title Direct Operations is excluded, not title.
-- Nevada title eligibility is Resident Title Agency and Non-Resident Title Agency only.
-- Non-Resident Title Plant is excluded, not title.
-- A fail value in approved_cell means stop. Do not change source rows.
-- manual_hold_source reports states_licensed as stored. Do not invent a jurisdiction.
-- A state outside FL, TX, NV, OH, MS, and VT is not added to the six-state projection.
--
-- Expected memberships, verified providers only: Florida agency 58638, title 2639,
-- excluded 36768, held 1; Texas agency 41202, title 830, excluded 5435, held 0;
-- Nevada agency 16742, title 127, excluded 1377, held 1; Ohio agency 4269, title 448,
-- excluded 532, held 7; Mississippi producer 815; Vermont producer 40.
-- Unresolved is 0 in each of those six states. held records: 9.
-- Unverified promoted rows are reported and are not included in those cells.
-- Data Pipeline measured 629 such rows. This file does not force that side count.

WITH source_rows AS (
  SELECT
    p.id AS provider_id,
    p.name,
    'FL'::text AS jurisdiction,
    dp.lines_of_authority AS license_types,
    ARRAY[]::text[] AS qualifications,
    NULL::text AS firm_license_type
  FROM public.providers AS p
  JOIN public.dfs_provider_promotions AS dpp ON dpp.provider_id = p.id
  JOIN public.dfs_producers AS dp ON dp.id = dpp.producer_id
  WHERE p.verified IS TRUE
  UNION ALL
  SELECT p.id, p.name, 'TX', tp.license_types, tp.qualifications, NULL
  FROM public.providers AS p
  JOIN public.tdi_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.tdi_producers AS tp ON tp.id = bridge.producer_id
  WHERE p.verified IS TRUE
  UNION ALL
  SELECT p.id, p.name, 'NV', np.license_types, np.qualifications, np.firm_license_type
  FROM public.providers AS p
  JOIN public.nv_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.nv_producers AS np ON np.id = bridge.producer_id
  WHERE p.verified IS TRUE
  UNION ALL
  SELECT p.id, p.name, 'OH', op.license_types, op.qualifications, NULL
  FROM public.providers AS p
  JOIN public.odi_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.odi_producers AS op ON op.id = bridge.producer_id
  WHERE p.verified IS TRUE
  UNION ALL
  SELECT p.id, p.name, 'MS', mp.license_types, mp.qualifications, NULL
  FROM public.providers AS p
  JOIN public.ms_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.ms_producers AS mp ON mp.id = bridge.producer_id
  WHERE p.verified IS TRUE
  UNION ALL
  SELECT p.id, p.name, 'VT', vp.license_types, vp.qualifications, NULL
  FROM public.providers AS p
  JOIN public.vt_provider_promotions AS bridge ON bridge.provider_id = p.id
  JOIN public.vt_producers AS vp ON vp.id = bridge.producer_id
  WHERE p.verified IS TRUE
),
classified AS (
  SELECT s.provider_id, s.name, s.jurisdiction, decided.discovery_class
  FROM source_rows AS s
  CROSS JOIN LATERAL (
    WITH raw_license AS (
      SELECT
        (raw.ordinality * 1000 + part.ordinality) AS ord,
        upper(regexp_replace(btrim(replace(normalize(coalesce(part.value, ''), NFKC), chr(160), ' ')), '\s+', ' ', 'g')) AS norm
      FROM unnest(coalesce(s.license_types, ARRAY[]::text[])) WITH ORDINALITY AS raw(value, ordinality)
      CROSS JOIN LATERAL unnest(regexp_split_to_array(coalesce(raw.value, ''), ';')) WITH ORDINALITY AS part(value, ordinality)
    ),
    license_norm AS (
      SELECT norm, min(ord) AS ord
      FROM raw_license
      WHERE norm <> ''
      GROUP BY norm
    ),
    raw_qual AS (
      SELECT
        (raw.ordinality * 1000 + part.ordinality) AS ord,
        upper(regexp_replace(btrim(replace(normalize(coalesce(part.value, ''), NFKC), chr(160), ' ')), '\s+', ' ', 'g')) AS norm
      FROM unnest(coalesce(s.qualifications, ARRAY[]::text[])) WITH ORDINALITY AS raw(value, ordinality)
      CROSS JOIN LATERAL unnest(regexp_split_to_array(coalesce(raw.value, ''), ';')) WITH ORDINALITY AS part(value, ordinality)
    ),
    qual_norm AS (
      SELECT norm, min(ord) AS ord
      FROM raw_qual
      WHERE norm <> ''
      GROUP BY norm
    ),
    packed AS (
      SELECT
        coalesce((SELECT array_agg(norm ORDER BY ord) FROM license_norm), ARRAY[]::text[]) AS tokens,
        coalesce((SELECT array_agg(norm ORDER BY ord) FROM qual_norm), ARRAY[]::text[]) AS quals,
        upper(regexp_replace(btrim(replace(normalize(coalesce(s.firm_license_type, ''), NFKC), chr(160), ' ')), '\s+', ' ', 'g')) AS firm_norm
    ),
    shaped AS (
      SELECT
        tokens,
        quals,
        CASE
          WHEN cardinality(tokens) > 0 THEN tokens
          WHEN cardinality(quals) > 0 THEN ARRAY[quals[1]]
          WHEN firm_norm <> '' THEN ARRAY[firm_norm]
          ELSE ARRAY[]::text[]
        END AS license_tokens,
        CASE
          WHEN cardinality(tokens) = 0 AND cardinality(quals) > 1 THEN quals[2:cardinality(quals)]
          WHEN cardinality(tokens) > 0 THEN coalesce((
            SELECT array_agg(q ORDER BY o)
            FROM unnest(quals) WITH ORDINALITY AS qual_item(q, o)
            WHERE NOT q = ANY (tokens)
          ), ARRAY[]::text[])
          ELSE ARRAY[]::text[]
        END AS products
      FROM packed
    ),
    flags AS (
      SELECT
        coalesce(bool_or(tag = 'agency'), false) AS has_agency,
        coalesce(bool_or(tag = 'title'), false) AS has_title,
        coalesce(bool_or(tag = 'excluded'), false) AS has_excluded,
        coalesce(bool_or(tag = 'unknown'), false) AS has_unknown,
        coalesce(bool_or(s.jurisdiction = 'FL' AND tag <> 'person'), false) AS has_seen
      FROM shaped
      CROSS JOIN LATERAL unnest(shaped.tokens || shaped.quals) AS token_item(norm)
      CROSS JOIN LATERAL (
        SELECT CASE
          WHEN s.jurisdiction = 'FL' AND (
            norm = 'AGENCY LICENSE'
            OR regexp_replace(norm, '^(NON-?RESIDENT|NON RESIDENT|NON-?RES)\s+', '') = 'AGENCY LICENSE'
          ) THEN 'agency'
          WHEN s.jurisdiction = 'TX' AND norm IN (
            'GENERAL LINES AGENCY', 'LIFE AGENCY', 'PERS LINES PROP AND CAS AGENCY', 'COUNTY MUTUAL AGENCY'
          ) THEN 'agency'
          WHEN s.jurisdiction = 'OH' AND norm = 'MAJOR LINES' THEN 'agency'
          WHEN s.jurisdiction = 'FL' AND (
            norm IN (
              'TITLE INS AGENCY - CORP OR FIRM', 'NONRESIDENT TITLE AGENCY', 'NON-RESIDENT TITLE AGENCY'
            )
            OR regexp_replace(norm, '^(NON-?RESIDENT|NON RESIDENT|NON-?RES)\s+', '') IN (
              'TITLE INS AGENCY - CORP OR FIRM', 'NONRESIDENT TITLE AGENCY', 'NON-RESIDENT TITLE AGENCY'
            )
          ) THEN 'title'
          WHEN s.jurisdiction = 'TX' AND norm = 'TITLE AGENCY' THEN 'title'
          WHEN s.jurisdiction = 'OH' AND norm IN ('TITLE', 'TITLE INSURANCE', 'TITLE INSURANCE MARKETING REP') THEN 'title'
          WHEN s.jurisdiction = 'OH' AND norm = 'AGENCY' THEN 'ignored'
          WHEN s.jurisdiction = 'FL' AND (norm LIKE '%CREDIT UNION%' OR norm LIKE '%CHARTER%') THEN 'unknown'
          WHEN s.jurisdiction = 'FL' AND (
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
            OR regexp_replace(norm, '^(NON-?RESIDENT|NON RESIDENT|NON-?RES)\s+', '') IN (
              'SERVICE WARRANTY', 'AUTOMOBILE WARRANTY', 'HOME WARRANTY', 'PUBLIC ADJUSTING FIRM',
              'INDEPENDENT ADJUSTING FIRM', 'MANAGING GENERAL AGENT', 'REINSURANCE INTERMEDIARY BROKER',
              'REINSURANCE INTERMEDIARY MANAGER', 'PORTABLE ELECTRONICS OR EYEWEAR - AGENT',
              'NON-RES PORTABLE ELECTRONICS OR EYEWEAR - AGENT', 'PORTABLE ELECTRONICS OR EYEWEAR LEAD - AGENT',
              'NON-RES PORTABLE ELECTRONICS OR EYEWEAR LEAD-AGENT', 'IN-TRANSIT & STORAGE PERS PROP', 'CREDIT',
              'NONRESIDENT CREDIT INSURANCE AGENT', 'RESIDENT TRAVEL INSURANCE', 'NON-RESIDENT TRAVEL INSURANCE',
              'RESIDENT MOTOR VEHICLE RENTAL', 'NON RESIDENT MOTOR VEHICLE RENTAL', 'BAIL BOND AGENCY LICENSE'
            )
          ) THEN 'excluded'
          WHEN s.jurisdiction = 'TX' AND (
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
          ) THEN 'excluded'
          WHEN s.jurisdiction = 'OH' AND (
            norm IN (
              'LIMITED LINES', 'LIMITED LINES PORTABLE ELECTRONICS', 'LIMITED LINES SELF-SERVICE STORAGE',
              'MANAGING GENERAL AGENT', 'SURPLUS LINES', 'SURETY BAIL BOND', 'NAVIGATOR',
              'THIRD PARTY ADMINISTRATOR', 'PUBLIC INSURANCE ADJUSTER', 'PUBLIC INSURANCE ADJUSTER AGENT',
              'REINSURANCE INTERMEDIARY BROKER', 'REINSURANCE INTERMEDIARY MANAGER', 'VIATICAL SETTLEMENT BROKER'
            )
            OR norm LIKE 'LIMITED LINES%'
          ) THEN 'excluded'
          WHEN s.jurisdiction = 'FL' AND (
            norm IN (
              'GEN LINES (PROP & CAS)', 'LIFE & VARIABLE ANNUITY', 'GENERAL LINES (PROP & CAS)',
              'PERSONAL LINES AGENT', 'LIFE', 'HEALTH', 'LIFE & HEALTH', 'LIFE INCL VARIABLE ANNUITY',
              'LIFE INCL VAR ANNUITY & HEALTH', 'CUSTOMER REPRESENTATIVE', 'TEMPORARY'
            )
            OR regexp_replace(norm, '^(NON-?RESIDENT|NON RESIDENT|NON-?RES)\s+', '') IN (
              'GEN LINES (PROP & CAS)', 'LIFE & VARIABLE ANNUITY', 'GENERAL LINES (PROP & CAS)',
              'PERSONAL LINES AGENT', 'LIFE', 'HEALTH', 'LIFE & HEALTH', 'LIFE INCL VARIABLE ANNUITY',
              'LIFE INCL VAR ANNUITY & HEALTH', 'CUSTOMER REPRESENTATIVE', 'TEMPORARY'
            )
          ) THEN 'person'
          ELSE 'unknown'
        END AS tag
      ) AS tagged
    )
    SELECT CASE
      WHEN s.jurisdiction = 'NV' AND cardinality(shaped.license_tokens) = 0 AND cardinality(shaped.quals) = 0 THEN 'unresolved'
      WHEN s.jurisdiction = 'NV' AND (
        'RESIDENT TITLE AGENCY' = ANY (shaped.license_tokens)
        OR 'NON-RESIDENT TITLE AGENCY' = ANY (shaped.license_tokens)
      ) THEN 'title'
      WHEN s.jurisdiction = 'NV' AND EXISTS (
        SELECT 1
        FROM unnest(shaped.license_tokens) AS firm(norm)
        WHERE firm.norm LIKE '%PRODUCER FIRM%'
          AND firm.norm NOT LIKE '%NON-RESIDENT%'
          AND firm.norm NOT LIKE '%NONRESIDENT%'
          AND firm.norm NOT LIKE 'NON RESIDENT%'
          AND (firm.norm = 'RESIDENT PRODUCER FIRM' OR firm.norm LIKE 'RESIDENT %')
      ) THEN 'agency'
      WHEN s.jurisdiction = 'NV' AND EXISTS (
        SELECT 1
        FROM unnest(shaped.license_tokens) AS firm(norm)
        WHERE firm.norm = 'NON-RESIDENT TITLE PLANT'
          OR firm.norm LIKE '%TITLE PLANT%'
          OR firm.norm LIKE '%SURPLUS%'
          OR firm.norm LIKE '%MANAGING GENERAL%'
          OR firm.norm LIKE '%REINSURANCE%'
          OR firm.norm LIKE '%ADJUSTER%'
          OR firm.norm LIKE '%THIRD PARTY ADMINISTRATOR%'
          OR firm.norm LIKE '%SERVICE CONTRACT%'
          OR firm.norm LIKE '%BAIL%'
          OR firm.norm LIKE '%MOTOR CLUB%'
          OR firm.norm LIKE '%FUNERAL%'
          OR firm.norm LIKE '%CEMETERY%'
          OR firm.norm LIKE '%UTILIZATION REVIEW%'
          OR firm.norm LIKE '%DAMAGE APPRAISER%'
          OR firm.norm LIKE '%EXTERNAL REVIEW%'
          OR firm.norm LIKE '%VIATICAL%'
          OR firm.norm LIKE '%INSURANCE CONSULTANT%'
          OR firm.norm IN (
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
          )
      ) THEN 'excluded'
      WHEN s.jurisdiction = 'NV' AND EXISTS (
        SELECT 1
        FROM unnest(shaped.license_tokens) AS firm(norm)
        WHERE firm.norm LIKE '%PRODUCER FIRM%'
          AND (
            firm.norm LIKE '%NON-RESIDENT%'
            OR firm.norm LIKE '%NONRESIDENT%'
            OR firm.norm LIKE 'NON RESIDENT%'
          )
      ) THEN CASE
        WHEN EXISTS (
          SELECT 1
          FROM unnest(shaped.products) AS product(norm)
          WHERE product.norm IN (
            'CASUALTY', 'PROPERTY', 'PROPERTY AND CASUALTY', 'PROPERTY & CASUALTY', 'LIFE', 'HEALTH',
            'ACCIDENT & HEALTH', 'ACCIDENT AND HEALTH', 'ACCIDENT & HEALTH OR SICKNESS',
            'ACCIDENT AND HEALTH OR SICKNESS', 'PERSONAL LINES', 'VARIABLE LIFE', 'VARIABLE ANNUITIES',
            'VAR. ANNUITIES/VAR. LIFE', 'VAR. ANNUITIES / VAR. LIFE', 'VAR. ANNUITIES', 'VAR. LIFE',
            'VAR ANNUITIES/VAR LIFE'
          )
        ) THEN 'agency'
        WHEN EXISTS (
          SELECT 1
          FROM unnest(shaped.products) AS product(norm)
          WHERE product.norm LIKE 'LIMITED LINES%'
            OR product.norm IN (
              'LIMITED LINES', 'CREDIT', 'TRAVEL', 'CAR RENTAL', 'PORTABLE ELECTRONICS', 'BAGGAGE',
              'SELF-SERVICE STORAGE', 'PET', 'LIMITED PORTABLE ELECTRONICS', 'LIMITED TRAVEL BAGGAGE',
              'PERSONAL PROPERTY STORAGE', 'LIMITED RENTAL CAR', 'LIMITED CREDIT', 'LIMITED CROP'
            )
        ) THEN 'excluded'
        ELSE 'held'
      END
      WHEN s.jurisdiction = 'NV' AND EXISTS (
        SELECT 1
        FROM unnest(shaped.license_tokens) AS firm(norm)
        WHERE firm.norm LIKE 'LIMITED LINES%'
          OR firm.norm IN (
            'LIMITED LINES', 'CREDIT', 'TRAVEL', 'CAR RENTAL', 'PORTABLE ELECTRONICS', 'BAGGAGE',
            'SELF-SERVICE STORAGE', 'PET', 'LIMITED PORTABLE ELECTRONICS', 'LIMITED TRAVEL BAGGAGE',
            'PERSONAL PROPERTY STORAGE', 'LIMITED RENTAL CAR', 'LIMITED CREDIT', 'LIMITED CROP'
          )
      ) THEN 'excluded'
      WHEN s.jurisdiction = 'NV' THEN 'held'
      WHEN s.jurisdiction IN ('MS', 'VT') AND cardinality(shaped.tokens) = 0 AND cardinality(shaped.quals) = 0 THEN 'unresolved'
      WHEN s.jurisdiction IN ('MS', 'VT') AND EXISTS (
        SELECT 1
        FROM unnest(shaped.tokens || shaped.quals) AS token_item(norm)
        WHERE token_item.norm LIKE '%ADJUSTER%'
      ) THEN 'excluded'
      WHEN s.jurisdiction IN ('MS', 'VT') THEN 'producer'
      WHEN s.jurisdiction = 'OH' AND cardinality(shaped.tokens) + cardinality(shaped.quals) = 0 THEN 'held'
      WHEN cardinality(shaped.tokens) + cardinality(shaped.quals) = 0 THEN 'unresolved'
      WHEN flags.has_agency THEN 'agency'
      WHEN flags.has_title THEN 'title'
      WHEN flags.has_excluded THEN 'excluded'
      WHEN s.jurisdiction = 'FL' AND NOT flags.has_seen THEN 'unresolved'
      WHEN flags.has_unknown THEN 'held'
      ELSE 'held'
    END AS discovery_class
    FROM shaped
    CROSS JOIN flags
  ) AS decided
),
census AS (
  SELECT jurisdiction, discovery_class, count(*) AS memberships
  FROM classified
  GROUP BY jurisdiction, discovery_class
)
SELECT report_section, jurisdiction, discovery_class, memberships, detail
FROM (
  SELECT
    'census'::text AS report_section,
    jurisdiction,
    discovery_class,
    memberships,
    NULL::text AS detail
  FROM census
  UNION ALL
  SELECT
    'approved_cell',
    expected.jurisdiction,
    expected.discovery_class,
    coalesce(census.memberships, 0),
    CASE
      WHEN coalesce(census.memberships, 0) = expected.memberships THEN 'pass'
      ELSE 'fail'
    END
  FROM (
    VALUES
      ('FL', 'agency', 58638::bigint),
      ('FL', 'title', 2639::bigint),
      ('FL', 'excluded', 36768::bigint),
      ('FL', 'held', 1::bigint),
      ('FL', 'unresolved', 0::bigint),
      ('TX', 'agency', 41202::bigint),
      ('TX', 'title', 830::bigint),
      ('TX', 'excluded', 5435::bigint),
      ('TX', 'held', 0::bigint),
      ('TX', 'unresolved', 0::bigint),
      ('NV', 'agency', 16742::bigint),
      ('NV', 'title', 127::bigint),
      ('NV', 'excluded', 1377::bigint),
      ('NV', 'held', 1::bigint),
      ('NV', 'unresolved', 0::bigint),
      ('OH', 'agency', 4269::bigint),
      ('OH', 'title', 448::bigint),
      ('OH', 'excluded', 532::bigint),
      ('OH', 'held', 7::bigint),
      ('OH', 'unresolved', 0::bigint),
      ('MS', 'producer', 815::bigint),
      ('MS', 'unresolved', 0::bigint),
      ('VT', 'producer', 40::bigint),
      ('VT', 'unresolved', 0::bigint)
  ) AS expected(jurisdiction, discovery_class, memberships)
  LEFT JOIN census
    ON census.jurisdiction = expected.jurisdiction
   AND census.discovery_class = expected.discovery_class
  UNION ALL
  SELECT
    'opero',
    expected.jurisdiction,
    classified.discovery_class,
    NULL::bigint,
    CASE
      WHEN classified.provider_id IS NULL THEN 'no source promotion for this jurisdiction'
      ELSE providers.name
    END
  FROM (VALUES ('TX'::text), ('VT'::text)) AS expected(jurisdiction)
  JOIN public.providers AS providers
    ON providers.id = 'c5f1e44f-8f30-4104-a49b-7ca721ad75ad'::uuid
  LEFT JOIN classified
    ON classified.provider_id = providers.id
   AND classified.jurisdiction = expected.jurisdiction
  UNION ALL
  SELECT
    'manual_hold_source',
    NULL::text,
    NULL::text,
    NULL::bigint,
    providers.id::text || ' states_licensed=' || coalesce(providers.states_licensed::text, 'null')
      || CASE providers.id::text
           WHEN 'f6aaca46-793c-416c-a23e-bfd6a38213c9' THEN ' approved_out_of_scope=MO license=8407824 role=agent'
           WHEN '83e94abe-2ce1-42b6-8455-ac88806ed514' THEN ' approved_out_of_scope=WA license=1241805 role=Insurance Producer'
           ELSE ''
         END
  FROM public.providers AS providers
  WHERE providers.id IN (
    'f6aaca46-793c-416c-a23e-bfd6a38213c9'::uuid,
    '83e94abe-2ce1-42b6-8455-ac88806ed514'::uuid
  )
  UNION ALL
  SELECT
    'outside_projection',
    state_code,
    NULL::text,
    count(DISTINCT providers.id),
    'keeps the existing directory predicate'
  FROM public.providers AS providers
  CROSS JOIN LATERAL unnest(coalesce(providers.states_licensed, ARRAY[]::text[])) AS state_code
  WHERE state_code IN ('NJ', 'NC', 'MA')
  GROUP BY state_code
  UNION ALL
  SELECT
    'unverified_promoted',
    expected.jurisdiction,
    NULL::text,
    coalesce(actual.memberships, 0),
    'excluded from approved published membership cells'
  FROM (VALUES ('FL'::text), ('TX'), ('NV'), ('OH'), ('MS'), ('VT')) AS expected(jurisdiction)
  LEFT JOIN (
    SELECT arm.jurisdiction, count(*) AS memberships
    FROM (
      SELECT 'FL'::text AS jurisdiction
      FROM public.providers AS providers
      JOIN public.dfs_provider_promotions AS bridge ON bridge.provider_id = providers.id
      WHERE providers.verified IS DISTINCT FROM true
      UNION ALL
      SELECT 'TX'
      FROM public.providers AS providers
      JOIN public.tdi_provider_promotions AS bridge ON bridge.provider_id = providers.id
      WHERE providers.verified IS DISTINCT FROM true
      UNION ALL
      SELECT 'NV'
      FROM public.providers AS providers
      JOIN public.nv_provider_promotions AS bridge ON bridge.provider_id = providers.id
      WHERE providers.verified IS DISTINCT FROM true
      UNION ALL
      SELECT 'OH'
      FROM public.providers AS providers
      JOIN public.odi_provider_promotions AS bridge ON bridge.provider_id = providers.id
      WHERE providers.verified IS DISTINCT FROM true
      UNION ALL
      SELECT 'MS'
      FROM public.providers AS providers
      JOIN public.ms_provider_promotions AS bridge ON bridge.provider_id = providers.id
      WHERE providers.verified IS DISTINCT FROM true
      UNION ALL
      SELECT 'VT'
      FROM public.providers AS providers
      JOIN public.vt_provider_promotions AS bridge ON bridge.provider_id = providers.id
      WHERE providers.verified IS DISTINCT FROM true
    ) AS arm
    GROUP BY arm.jurisdiction
  ) AS actual ON actual.jurisdiction = expected.jurisdiction
) AS report
ORDER BY report_section, jurisdiction, discovery_class;
