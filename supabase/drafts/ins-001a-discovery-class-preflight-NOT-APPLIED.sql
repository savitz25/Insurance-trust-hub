-- NOT APPLIED
-- INS-THUNDERSTORM-001A discovery class read model: READ-ONLY PREFLIGHT.
-- One SELECT inside a READ ONLY transaction that ends in ROLLBACK. It creates
-- nothing and changes nothing. Run as postgres, because the source tables are
-- not readable by API roles.
--
-- The classification text below is the same as discovery_private.provider_class_source
-- in the forward file, and scripts/check-ins-001a-read-model.ts fails if they differ.
--
-- Result: every row with kind 'gate' must say ok = true before the forward file
-- is run. Rows with kind 'info' have no approved number and need a person to read them.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '120s';

WITH license_class_map (state, kind, token, role) AS (VALUES
  ('FL', 'type', 'AGENCY LICENSE', 'agency'),
  ('FL', 'type', 'TITLE INS AGENCY - CORP OR FIRM', 'title'),
  ('FL', 'type', 'NONRESIDENT TITLE AGENCY', 'title'),
  ('FL', 'type', 'NON-RESIDENT TITLE AGENCY', 'title'),
  ('FL', 'type', 'SERVICE WARRANTY', 'excluded'),
  ('FL', 'type', 'AUTOMOBILE WARRANTY', 'excluded'),
  ('FL', 'type', 'HOME WARRANTY', 'excluded'),
  ('FL', 'type', 'PUBLIC ADJUSTING FIRM', 'excluded'),
  ('FL', 'type', 'INDEPENDENT ADJUSTING FIRM', 'excluded'),
  ('FL', 'type', 'MANAGING GENERAL AGENT', 'excluded'),
  ('FL', 'type', 'REINSURANCE INTERMEDIARY BROKER', 'excluded'),
  ('FL', 'type', 'REINSURANCE INTERMEDIARY MANAGER', 'excluded'),
  ('FL', 'type', 'BAIL BOND AGENCY LICENSE', 'excluded'),
  ('FL', 'type', 'PORTABLE ELECTRONICS OR EYEWEAR - AGENT', 'excluded'),
  ('FL', 'type', 'NON-RES PORTABLE ELECTRONICS OR EYEWEAR - AGENT', 'excluded'),
  ('FL', 'type', 'PORTABLE ELECTRONICS OR EYEWEAR LEAD - AGENT', 'excluded'),
  ('FL', 'type', 'NON-RES PORTABLE ELECTRONICS OR EYEWEAR LEAD-AGENT', 'excluded'),
  ('FL', 'type', 'IN-TRANSIT & STORAGE PERS PROP', 'excluded'),
  ('FL', 'type', 'CREDIT', 'excluded'),
  ('FL', 'type', 'NONRESIDENT CREDIT INSURANCE AGENT', 'excluded'),
  ('FL', 'type', 'RESIDENT TRAVEL INSURANCE', 'excluded'),
  ('FL', 'type', 'NON-RESIDENT TRAVEL INSURANCE', 'excluded'),
  ('FL', 'type', 'RESIDENT MOTOR VEHICLE RENTAL', 'excluded'),
  ('FL', 'type', 'NON RESIDENT MOTOR VEHICLE RENTAL', 'excluded'),
  ('TX', 'type', 'GENERAL LINES AGENCY', 'agency'),
  ('TX', 'type', 'LIFE AGENCY', 'agency'),
  ('TX', 'type', 'PERS LINES PROP AND CAS AGENCY', 'agency'),
  ('TX', 'type', 'COUNTY MUTUAL AGENCY', 'agency'),
  ('TX', 'type', 'TITLE AGENCY', 'title'),
  ('TX', 'type', 'TITLE DIRECT OPERATIONS', 'title'),
  ('TX', 'type', 'SURPLUS LINES AGENCY', 'excluded'),
  ('TX', 'type', 'MANAGING GENERAL AGENCY', 'excluded'),
  ('TX', 'type', 'SPECIALTY INSURANCE AGENCY', 'excluded'),
  ('TX', 'type', 'REINSURANCE BROKER', 'excluded'),
  ('TX', 'type', 'REINSURANCE MANAGER', 'excluded'),
  ('TX', 'type', 'RISK MANAGER AGENCY', 'excluded'),
  ('TX', 'type', 'LIFE STLMNT BROKER', 'excluded'),
  ('TX', 'type', 'LIFE STLMNT PROVIDER', 'excluded'),
  ('TX', 'type', 'LIFE STLMNT LE ESTIMATOR', 'excluded'),
  ('TX', 'type', 'LIMITED LINES AGENCY', 'excluded'),
  ('TX', 'type', 'PRE-NEED AGENCY', 'excluded'),
  ('TX', 'type', 'ADJUSTER', 'excluded'),
  ('TX', 'type', 'PUBLIC INSURANCE ADJUSTER', 'excluded'),
  ('TX', 'type', 'LI AGY NOT EXCEEDING $25,000', 'excluded'),
  ('TX', 'type', 'DISCOUNT HTHCARE PRGM OPER REG', 'excluded'),
  ('OH', 'type', 'MAJOR LINES', 'agency'),
  ('OH', 'type', 'TITLE', 'title'),
  ('OH', 'type', 'TITLE INSURANCE', 'title'),
  ('OH', 'type', 'TITLE INSURANCE MARKETING REP', 'title'),
  ('OH', 'type', 'LIMITED LINES', 'excluded'),
  ('OH', 'type', 'LIMITED LINES PORTABLE ELECTRONICS', 'excluded'),
  ('OH', 'type', 'LIMITED LINES SELF-SERVICE STORAGE', 'excluded'),
  ('OH', 'type', 'MANAGING GENERAL AGENT', 'excluded'),
  ('OH', 'type', 'SURPLUS LINES', 'excluded'),
  ('OH', 'type', 'SURETY BAIL BOND', 'excluded'),
  ('OH', 'type', 'NAVIGATOR', 'excluded'),
  ('NV', 'type', 'RESIDENT PRODUCER FIRM', 'agency'),
  ('NV', 'type', 'NON-RESIDENT PRODUCER FIRM', 'agency_if_core'),
  ('NV', 'type', 'RESIDENT TITLE AGENCY', 'title'),
  ('NV', 'type', 'NON-RESIDENT TITLE AGENCY', 'title'),
  ('NV', 'type', 'NON-RESIDENT TITLE PLANT', 'title'),
  ('NV', 'type', 'RESIDENT SURPLUS LINES BROKER', 'excluded'),
  ('NV', 'type', 'NON-RESIDENT SURPLUS LINES BROKER', 'excluded'),
  ('NV', 'type', 'RESIDENT MANAGING GENERAL AGENCY', 'excluded'),
  ('NV', 'type', 'NON-RESIDENT MANAGING GENERAL AGENCY', 'excluded'),
  ('NV', 'type', 'RESIDENT INSURANCE CONSULTANT', 'excluded'),
  ('NV', 'type', 'NON-RESIDENT REINSURANCE INTERMEDIARY BROKER', 'excluded'),
  ('NV', 'type', 'RESIDENT REINSURANCE INTERMEDIARY BROKER', 'excluded'),
  ('NV', 'type', 'NON-RESIDENT REINSURANCE INTERMEDIARY MANAGER', 'excluded'),
  ('NV', 'type', 'RESIDENT REINSURANCE INTERMEDIARY MANAGER', 'excluded'),
  ('NV', 'type', 'NON-RESIDENT PROVIDER OF VIATICAL SETTLEMENTS', 'excluded'),
  ('NV', 'type', 'RESIDENT PROVIDER OF VIATICAL SETTLEMENTS', 'excluded'),
  ('NV', 'type', 'NON-RESIDENT BROKER OF VIATICAL SETTLEMENTS', 'excluded'),
  ('NV', 'type', 'INDEPENDENT ADJUSTER', 'excluded'),
  ('NV', 'type', 'PUBLIC ADJUSTER', 'excluded'),
  ('NV', 'line', 'CASUALTY', 'core'),
  ('NV', 'line', 'PROPERTY', 'core'),
  ('NV', 'line', 'PROPERTY AND CASUALTY', 'core'),
  ('NV', 'line', 'PROPERTY & CASUALTY', 'core'),
  ('NV', 'line', 'LIFE', 'core'),
  ('NV', 'line', 'ACCIDENT & HEALTH', 'core'),
  ('NV', 'line', 'ACCIDENT AND HEALTH', 'core'),
  ('NV', 'line', 'ACCIDENT & HEALTH OR SICKNESS', 'core'),
  ('NV', 'line', 'ACCIDENT AND HEALTH OR SICKNESS', 'core'),
  ('NV', 'line', 'PERSONAL LINES', 'core'),
  ('NV', 'line', 'VARIABLE LIFE', 'core')
),
reviewed_listing (slug, state, license_number, class) AS (VALUES
  ('opero-labs-inc-6020106', 'TX', '3562061', 'agency')
),
-- CLASS SOURCE BEGIN
source_rows AS (
  SELECT 'FL'::text AS state, 'dfs_producers'::text AS source_table, s.id AS source_record_id,
         l.provider_id, s.lines_of_authority AS types, '{}'::text[] AS lines
  FROM public.dfs_provider_promotions l JOIN public.dfs_producers s ON s.id = l.producer_id
  UNION ALL
  SELECT 'TX', 'tdi_producers', s.id, l.provider_id, s.license_types, '{}'::text[]
  FROM public.tdi_provider_promotions l JOIN public.tdi_producers s ON s.id = l.producer_id
  UNION ALL
  SELECT 'OH', 'odi_producers', s.id, l.provider_id, s.license_types, '{}'::text[]
  FROM public.odi_provider_promotions l JOIN public.odi_producers s ON s.id = l.producer_id
  UNION ALL
  -- qualifications[1] repeats the firm license type. It is not a line.
  SELECT 'NV', 'nv_producers', s.id, l.provider_id, ARRAY[s.firm_license_type], s.qualifications[2:]
  FROM public.nv_provider_promotions l JOIN public.nv_producers s ON s.id = l.producer_id
  UNION ALL
  SELECT 'MS', 'ms_producers', s.id, l.provider_id, '{}'::text[], '{}'::text[]
  FROM public.ms_provider_promotions l JOIN public.ms_producers s ON s.id = l.producer_id
  UNION ALL
  SELECT 'VT', 'vt_producers', s.id, l.provider_id, '{}'::text[], '{}'::text[]
  FROM public.vt_provider_promotions l JOIN public.vt_producers s ON s.id = l.producer_id
),
tokens AS (
  SELECT r.source_table, r.source_record_id, r.state, v.kind,
         upper(btrim(regexp_replace(normalize(part.piece, NFKC), '\s+', ' ', 'g'))) AS token
  FROM source_rows r
  CROSS JOIN LATERAL (VALUES ('type'::text, r.types), ('line'::text, r.lines)) AS v(kind, vals)
  CROSS JOIN LATERAL unnest(v.vals) AS u(raw)
  CROSS JOIN LATERAL regexp_split_to_table(u.raw, ';') AS part(piece)
),
roles AS (
  SELECT t.source_table, t.source_record_id,
         bool_or(t.kind = 'type' AND m.role = 'agency')         AS has_agency,
         bool_or(t.kind = 'type' AND m.role = 'agency_if_core') AS has_conditional,
         bool_or(t.kind = 'line' AND m.role = 'core')           AS has_core,
         bool_or(t.kind = 'type' AND m.role = 'title')          AS has_title,
         bool_or(t.kind = 'type' AND m.role IS NULL)            AS has_unknown,
         bool_or(t.kind = 'type')                               AS has_type
  FROM tokens t
  LEFT JOIN license_class_map m
    ON m.state = t.state AND m.kind = t.kind AND m.token = t.token
  WHERE t.token <> ''
  GROUP BY t.source_table, t.source_record_id
),
candidates AS (
  SELECT r.provider_id, r.state, r.source_table, r.source_record_id,
         CASE
           WHEN r.state IN ('MS', 'VT')                                 THEN 'neutral'
           WHEN coalesce(x.has_agency, false)                           THEN 'agency'
           WHEN coalesce(x.has_conditional, false)
                AND coalesce(x.has_core, false)                         THEN 'agency'
           WHEN coalesce(x.has_conditional, false)                      THEN 'held'
           WHEN coalesce(x.has_title, false)                            THEN 'title'
           WHEN NOT coalesce(x.has_type, false)
                OR coalesce(x.has_unknown, false)                       THEN 'held'
           ELSE 'excluded'
         END AS class
  FROM source_rows r
  LEFT JOIN roles x
    ON x.source_table = r.source_table AND x.source_record_id = r.source_record_id
  UNION ALL
  SELECT p.id, e.state, 'reviewed_listing', NULL::uuid, e.class
  FROM reviewed_listing e
  JOIN public.providers p
    ON p.slug = e.slug
   AND p.license_info @> jsonb_build_object('licenses', jsonb_build_array(
         jsonb_build_object('state', e.state, 'license_number', e.license_number)))
),
ranked AS (
  SELECT c.*,
         row_number() OVER (
           PARTITION BY c.provider_id
           ORDER BY array_position(ARRAY['agency', 'title', 'neutral', 'held', 'excluded'], c.class),
                    c.state, c.source_table, c.source_record_id
         ) AS pick,
         count(*) OVER (PARTITION BY c.provider_id) AS source_count
  FROM candidates c
),
class_source AS MATERIALIZED (
  SELECT p.id AS provider_id,
         coalesce(k.class, 'held') AS class,
         CASE
           WHEN k.state IS NOT NULL               THEN k.state
           WHEN p.states_licensed[1] ~ '^[A-Z]{2}$' THEN p.states_licensed[1]
           ELSE 'XX'
         END AS state,
         coalesce(k.source_table, 'none') AS source_table,
         k.source_record_id,
         coalesce(k.source_count, 0) AS source_count
  FROM public.providers p
  LEFT JOIN ranked k ON k.provider_id = p.id AND k.pick = 1
  WHERE p.verified
),
-- CLASS SOURCE END
by_class AS MATERIALIZED (
  SELECT state, class, count(*) AS n,
         count(*) FILTER (WHERE source_table <> 'none') AS linked
  FROM class_source GROUP BY state, class
),
nv AS MATERIALIZED (
  SELECT c.class,
         EXISTS (SELECT 1 FROM regexp_split_to_table(s.firm_license_type, ';') t
                 WHERE upper(btrim(t)) = 'RESIDENT PRODUCER FIRM')     AS resident,
         EXISTS (SELECT 1 FROM regexp_split_to_table(s.firm_license_type, ';') t
                 WHERE upper(btrim(t)) = 'NON-RESIDENT PRODUCER FIRM') AS non_resident,
         coalesce(cardinality(s.qualifications[2:]), 0) = 0            AS no_line
  FROM class_source c JOIN public.nv_producers s ON s.id = c.source_record_id
  WHERE c.source_table = 'nv_producers'
),
oh AS MATERIALIZED (
  SELECT c.class, s.license_types,
         'Major Lines' = ANY (s.license_types) AS whole_value,
         (SELECT count(*) FROM unnest(s.license_types) v, regexp_split_to_table(v, ';') t
          WHERE btrim(t) <> '') AS type_count
  FROM class_source c JOIN public.odi_producers s ON s.id = c.source_record_id
  WHERE c.source_table = 'odi_producers'
),
unmapped AS MATERIALIZED (
  SELECT t.state, t.token, count(DISTINCT t.source_record_id) AS n
  FROM tokens t
  JOIN class_source c ON c.source_table = t.source_table AND c.source_record_id = t.source_record_id
  LEFT JOIN license_class_map m ON m.state = t.state AND m.kind = t.kind AND m.token = t.token
  WHERE t.kind = 'type' AND m.role IS NULL AND c.class = 'held' AND t.state IN ('FL', 'TX', 'OH', 'NV')
  GROUP BY t.state, t.token
),
expected (ord, name, state, class, want) AS (VALUES
  (1,  'FL agency',   'FL', 'agency',   58638),
  (2,  'FL title',    'FL', 'title',     2639),
  (3,  'FL held',     'FL', 'held',         1),
  (4,  'FL excluded', 'FL', 'excluded', 36768),
  (5,  'OH agency',   'OH', 'agency',    4269),
  (6,  'OH title',    'OH', 'title',      448),
  (7,  'OH excluded', 'OH', 'excluded',   532),
  (8,  'OH held',     'OH', 'held',         7),
  (9,  'TX agency, reviewed manual record included', 'TX', 'agency', 41202),
  (10, 'MS neutral',  'MS', 'neutral',    815),
  (11, 'VT neutral',  'VT', 'neutral',     40)
),
report (ord, kind, name, want, got) AS (
  SELECT e.ord, 'gate', e.name, e.want::text,
         coalesce((SELECT b.linked FROM by_class b WHERE b.state = e.state AND b.class = e.class), 0)::text
  FROM expected e
  UNION ALL SELECT 20, 'gate', 'NV resident producer firms, all agency', '1951',
         (SELECT count(*) FROM nv WHERE resident AND class = 'agency')::text
  UNION ALL SELECT 21, 'gate', 'NV non-resident producer firms with a core line', '14791',
         (SELECT count(*) FROM nv WHERE non_resident AND NOT resident AND class = 'agency')::text
  UNION ALL SELECT 22, 'gate', 'NV non-resident producer firm with no line, held', '1',
         (SELECT count(*) FROM nv WHERE non_resident AND NOT resident AND no_line AND class = 'held')::text
  UNION ALL SELECT 30, 'gate', 'agency total, one row per provider', '120851',
         (SELECT count(*) FROM class_source WHERE class = 'agency')::text
  UNION ALL SELECT 31, 'gate', 'verified providers with no promotion row', '3',
         (SELECT count(*) FROM class_source WHERE source_table IN ('none', 'reviewed_listing'))::text
  UNION ALL SELECT 32, 'gate', 'reviewed manual record matched its license evidence', '1',
         (SELECT count(*) FROM class_source WHERE source_table = 'reviewed_listing')::text
  UNION ALL SELECT 33, 'gate', 'providers with two or more class sources', '0',
         (SELECT count(*) FROM class_source WHERE source_count > 1)::text
  UNION ALL SELECT 34, 'gate', 'rows whose class state is not in states_licensed', '0',
         (SELECT count(*) FROM class_source c JOIN public.providers p ON p.id = c.provider_id
          WHERE c.source_table <> 'none' AND NOT (c.state = ANY (p.states_licensed)))::text
  UNION ALL SELECT 40, 'gate', 'forward object names are free', 'true',
         (to_regclass('public.provider_discovery_class') IS NULL
          AND to_regnamespace('discovery_private') IS NULL)::text
  UNION ALL SELECT 41, 'gate', 'running as postgres', 'postgres', current_user::text
  UNION ALL SELECT 42, 'gate', 'idx_providers_verified_name_id exists and is valid', 'true',
         (EXISTS (SELECT 1 FROM pg_catalog.pg_index i
                  WHERE i.indexrelid = to_regclass('public.idx_providers_verified_name_id')
                    AND i.indisvalid))::text
  UNION ALL SELECT 50, 'info', 'verified providers in total', NULL, (SELECT count(*) FROM class_source)::text
  UNION ALL SELECT 51, 'info', 'OH agencies with more than one type (approved note: 171)', NULL,
         (SELECT count(*) FROM oh WHERE class = 'agency' AND type_count > 1)::text
  UNION ALL SELECT 52, 'info', 'OH agencies matched only after splitting on a semicolon', NULL,
         (SELECT count(*) FROM oh WHERE class = 'agency' AND NOT whole_value)::text
  UNION ALL SELECT 53, 'info', 'NV non-resident producer firms with only non-core lines, held', NULL,
         (SELECT count(*) FROM nv WHERE non_resident AND NOT resident AND NOT no_line AND class = 'held')::text
  UNION ALL SELECT 54, 'info', 'TX excluded that hold LI Agy Not Exceeding $25,000', NULL,
         (SELECT count(*) FROM class_source c JOIN public.tdi_producers s ON s.id = c.source_record_id
          WHERE c.source_table = 'tdi_producers' AND c.class = 'excluded'
            AND 'LI Agy Not Exceeding $25,000' = ANY (s.license_types))::text
  UNION ALL SELECT 55, 'info', 'TX title only through Title Direct Operations', NULL,
         (SELECT count(*) FROM class_source c JOIN public.tdi_producers s ON s.id = c.source_record_id
          WHERE c.source_table = 'tdi_producers' AND c.class = 'title'
            AND NOT ('Title Agency' = ANY (s.license_types)))::text
  UNION ALL SELECT 56, 'info', 'FL credential links whose source_record_id is not a dfs_producers id', NULL,
         (SELECT count(*) FROM public.source_record_links k
          WHERE k.source_table = 'dfs_producers'
            AND NOT EXISTS (SELECT 1 FROM public.dfs_producers d WHERE d.id::text = k.source_record_id))::text
  UNION ALL SELECT 57, 'info', 'FL agencies whose linked credential class is not AGENCY LICENSE', NULL,
         (SELECT count(*) FROM class_source c
          JOIN public.source_record_links k
            ON k.source_table = 'dfs_producers' AND k.source_record_id = c.source_record_id::text
          JOIN public.license_credentials l ON l.id = k.credential_id
          WHERE c.source_table = 'dfs_producers' AND c.class = 'agency'
            AND upper(btrim(l.license_class)) IS DISTINCT FROM 'AGENCY LICENSE')::text
  UNION ALL SELECT 58, 'info', 'server version', NULL, current_setting('server_version')
  UNION ALL SELECT 60, 'info', 'class ' || b.state || ' ' || b.class, NULL, b.n::text FROM by_class b
  UNION ALL SELECT 70, 'info', 'held by unmapped ' || u.state || ' type: ' || u.token, NULL, u.n::text FROM unmapped u
  UNION ALL SELECT 80, 'info', 'no promotion row: ' || p.slug || ' ' || c.state || ' ' || c.class, NULL, c.source_table
         FROM class_source c JOIN public.providers p ON p.id = c.provider_id
         WHERE c.source_table IN ('none', 'reviewed_listing')
           AND (SELECT count(*) FROM class_source x WHERE x.source_table IN ('none', 'reviewed_listing')) <= 25
)
SELECT kind, name, want AS expected, got AS actual,
       CASE WHEN kind = 'gate' THEN want = got END AS ok
FROM report
ORDER BY ord, name;

ROLLBACK;
