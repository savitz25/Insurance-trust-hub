-- INS-THUNDERSTORM-001A-R4 rollback
-- Status: NOT APPLIED. NOT AUTHORIZED.
-- Before running this file, set INS_THUNDERSTORM_001A_DISCOVERY_PROJECTION off
-- and deploy that build. The flag-off application does not read this table,
-- so dropping it preserves existing profile robots: noIndex from verified only.
-- Verify that application behavior before removing the schema.
-- This file does not rewrite stored license text, the verified flag, slug, or id.
-- It does not drop a column from public.providers.
-- Required privilege: table owner.
-- Expected lock: ACCESS EXCLUSIVE on provider_discovery_membership only.
-- On SQLSTATE 55P03, stop. Do not raise lock_timeout.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.
-- Run with autocommit. Do not wrap this file in a transaction.

SET lock_timeout = '3s';
SET statement_timeout = '15s';

DROP TABLE IF EXISTS public.provider_discovery_membership;
DROP FUNCTION IF EXISTS public.r4_discovery_class(text, text[], text[], text);
