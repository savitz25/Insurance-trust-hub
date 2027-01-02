-- INS-THUNDERSTORM-001A-R5 application read access
-- Status: NOT APPLIED. NOT AUTHORIZED. Separate from 02-ddl.sql.
-- Run only after 06-verify-counts.sql passes and before the feature flag is considered.
-- Least privilege: column SELECT for anon and authenticated on the membership
-- columns the application reads. The source row id and folded license numbers
-- stay with the table owner. No INSERT, DELETE, or TRUNCATE grant, and no
-- privilege grant for row changes. The last statement stamps access_granted_at.
-- It does not change provider rows.
-- The backfill cursor and the classifier functions stay revoked from PUBLIC,
-- anon, and authenticated. The table owner runs the backfill.
-- RLS stays forced. A denied or failed read stays not-ready in the application.
-- On SQLSTATE 55P03, stop. Do not raise lock_timeout.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.

SET lock_timeout = '3s';
SET statement_timeout = '15s';

REVOKE ALL ON TABLE public.provider_discovery_membership FROM PUBLIC;
REVOKE ALL ON TABLE public.provider_discovery_membership FROM anon;
REVOKE ALL ON TABLE public.provider_discovery_membership FROM authenticated;
GRANT SELECT (
  provider_id,
  jurisdiction,
  discovery_class,
  classification_evidence,
  source_table,
  policy_version
) ON TABLE public.provider_discovery_membership TO anon;
GRANT SELECT (
  provider_id,
  jurisdiction,
  discovery_class,
  classification_evidence,
  source_table,
  policy_version
) ON TABLE public.provider_discovery_membership TO authenticated;
REVOKE ALL ON FUNCTION public.r5_discovery_class(text, text[], text[], text) FROM anon;
REVOKE ALL ON FUNCTION public.r5_discovery_class(text, text[], text[], text) FROM authenticated;
REVOKE ALL ON FUNCTION public.r5_fold_license_numbers(jsonb, text) FROM anon;
REVOKE ALL ON FUNCTION public.r5_fold_license_numbers(jsonb, text) FROM authenticated;
REVOKE ALL ON FUNCTION public.r5_backfill_next_batch(text) FROM anon;
REVOKE ALL ON FUNCTION public.r5_backfill_next_batch(text) FROM authenticated;

DROP POLICY IF EXISTS provider_discovery_membership_read ON public.provider_discovery_membership;
CREATE POLICY provider_discovery_membership_read
  ON public.provider_discovery_membership
  FOR SELECT
  TO anon, authenticated
  USING (true);

REVOKE ALL ON TABLE public.provider_discovery_projection_status FROM PUBLIC;
REVOKE ALL ON TABLE public.provider_discovery_projection_status FROM anon;
REVOKE ALL ON TABLE public.provider_discovery_projection_status FROM authenticated;
GRANT SELECT ON TABLE public.provider_discovery_projection_status TO anon;
GRANT SELECT ON TABLE public.provider_discovery_projection_status TO authenticated;

DROP POLICY IF EXISTS provider_discovery_projection_status_read ON public.provider_discovery_projection_status;
CREATE POLICY provider_discovery_projection_status_read
  ON public.provider_discovery_projection_status
  FOR SELECT
  TO anon, authenticated
  USING (true);

REVOKE ALL ON TABLE public.provider_discovery_backfill_cursor FROM PUBLIC;
REVOKE ALL ON TABLE public.provider_discovery_backfill_cursor FROM anon;
REVOKE ALL ON TABLE public.provider_discovery_backfill_cursor FROM authenticated;

-- Stamp access only after backfill and count verification. This does not stamp refresh.
UPDATE public.provider_discovery_projection_status
SET access_granted_at = now()
WHERE id = 1
  AND policy_version = 'ins-thunderstorm-001a-r5.2'
  AND backfill_completed_at IS NOT NULL
  AND counts_verified_at IS NOT NULL;
