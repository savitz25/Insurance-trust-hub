-- INS-THUNDERSTORM-001A-R5 access rollback
-- Status: NOT APPLIED. NOT AUTHORIZED.
-- Removes the application read policy and the SELECT grants.
-- The tables stay. RLS stays forced, so anon and authenticated lose read access.
-- Set the feature flag off and deploy that build before this file.
-- The flag-off application does not require these grants.
-- On SQLSTATE 55P03, stop. Do not raise lock_timeout.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.
-- Run with autocommit. Do not wrap this file in a transaction.

SET lock_timeout = '3s';
SET statement_timeout = '15s';

DROP POLICY IF EXISTS provider_discovery_membership_read ON public.provider_discovery_membership;
DROP POLICY IF EXISTS provider_discovery_projection_status_read ON public.provider_discovery_projection_status;

-- A second run after 07-rollback.sql has dropped the tables is a no-op.
-- The intended order still revokes while the tables exist.
DO $access_rollback$
BEGIN
  IF to_regclass('public.provider_discovery_membership') IS NOT NULL THEN
    EXECUTE 'REVOKE SELECT ON TABLE public.provider_discovery_membership FROM anon';
    EXECUTE 'REVOKE SELECT ON TABLE public.provider_discovery_membership FROM authenticated';
  END IF;
  IF to_regclass('public.provider_discovery_projection_status') IS NOT NULL THEN
    EXECUTE 'REVOKE SELECT ON TABLE public.provider_discovery_projection_status FROM anon';
    EXECUTE 'REVOKE SELECT ON TABLE public.provider_discovery_projection_status FROM authenticated';
  END IF;
END
$access_rollback$;
