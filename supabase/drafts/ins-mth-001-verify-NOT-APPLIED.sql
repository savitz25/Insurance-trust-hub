-- NOT APPLIED
-- Read-only verification SELECTs for INS-MTH-ACCOUNTS-001.
-- Do not run against production or any hosted database.
-- Expected after the grant drafts:
--   anon has no privileges on the saved tables
--   authenticated has SELECT, INSERT, UPDATE, DELETE only
--   PUBLIC, anon, and authenticated have no EXECUTE on handle_new_insurance_user()

SELECT
  table_name,
  grantee,
  privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN (
    'insurance_user_profiles',
    'saved_providers',
    'drug_baskets',
    'drug_basket_items',
    'saved_calculator_results',
    'provider_comparisons',
    'provider_comparison_items',
    'insurance_research_wallets',
    'research_sessions'
  )
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
ORDER BY table_name, grantee, privilege_type;

SELECT
  routine_name,
  grantee,
  privilege_type
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND routine_name = 'handle_new_insurance_user'
ORDER BY grantee, privilege_type;
