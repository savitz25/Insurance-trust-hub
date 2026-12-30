-- NOT APPLIED
-- INS-MTH-ACCOUNTS-001 handle_new_insurance_user execute grants.
-- Do not run against production or any hosted database.
-- Intent: revoke EXECUTE on public.handle_new_insurance_user() from PUBLIC, anon, and authenticated.
-- The SECURITY DEFINER trigger on auth.users continues to run as the function owner.

BEGIN;

REVOKE EXECUTE ON FUNCTION public.handle_new_insurance_user() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.handle_new_insurance_user() FROM anon;
REVOKE EXECUTE ON FUNCTION public.handle_new_insurance_user() FROM authenticated;

COMMIT;
