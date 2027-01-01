-- NOT APPLIED
-- INS-THUNDERSTORM-001A discovery class read model: ROLLBACK.
-- Do not run without a separate approval.
--
-- Drops only the objects the forward file created. No CASCADE: if anything else
-- came to depend on them, this stops and changes nothing. providers and every
-- source table keep all rows and columns.
--
-- Safe with either app version. Code from before the read model never reads
-- these objects. Code from this branch sees the missing relation and returns to
-- its earlier predicates on the same request.

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DROP TABLE IF EXISTS public.provider_discovery_class;
DROP FUNCTION IF EXISTS discovery_private.refresh_provider_discovery_class(integer, numeric);
DROP VIEW IF EXISTS discovery_private.provider_class_source;
DROP TABLE IF EXISTS discovery_private.reviewed_listing;
DROP TABLE IF EXISTS discovery_private.license_class_map;
DROP SCHEMA IF EXISTS discovery_private;

NOTIFY pgrst, 'reload schema';

COMMIT;
