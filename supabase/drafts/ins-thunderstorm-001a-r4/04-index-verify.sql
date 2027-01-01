-- INS-THUNDERSTORM-001A-R4 index verification
-- Status: NOT APPLIED. NOT AUTHORIZED.
-- This statement is read only. If every indisvalid value is true, stop here.
-- If indisvalid is false, do not REINDEX inside a transaction.
-- Run the matching recovery statement by itself, with autocommit, then rerun 03-indexes.sql
-- for that index only.
-- On SQLSTATE 55P03, stop. Do not raise lock_timeout.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.

SELECT
  c.relname AS index_name,
  i.indisvalid,
  i.indisready,
  i.indislive
FROM pg_index AS i
JOIN pg_class AS c
  ON c.oid = i.indexrelid
JOIN pg_class AS t
  ON t.oid = i.indrelid
JOIN pg_namespace AS n
  ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND t.relname = 'provider_discovery_membership'
ORDER BY c.relname;

-- Recovery, run only when indisvalid is false for that index. One statement. Autocommit.
-- DROP INDEX CONCURRENTLY IF EXISTS public.provider_discovery_membership_agency_jurisdiction_idx;
-- DROP INDEX CONCURRENTLY IF EXISTS public.provider_discovery_membership_class_idx;
