-- NOT APPLIED
-- INS-MTH-ACCOUNTS-001 saved-table grants.
-- Do not run against production or any hosted database.
-- Intent: revoke all privileges on saved consumer tables from anon.
-- authenticated keeps SELECT, INSERT, UPDATE, DELETE only.

BEGIN;

REVOKE ALL ON TABLE public.insurance_user_profiles FROM anon;
REVOKE ALL ON TABLE public.saved_providers FROM anon;
REVOKE ALL ON TABLE public.drug_baskets FROM anon;
REVOKE ALL ON TABLE public.drug_basket_items FROM anon;
REVOKE ALL ON TABLE public.saved_calculator_results FROM anon;
REVOKE ALL ON TABLE public.provider_comparisons FROM anon;
REVOKE ALL ON TABLE public.provider_comparison_items FROM anon;
REVOKE ALL ON TABLE public.insurance_research_wallets FROM anon;
REVOKE ALL ON TABLE public.research_sessions FROM anon;

REVOKE ALL ON TABLE public.insurance_user_profiles FROM authenticated;
REVOKE ALL ON TABLE public.saved_providers FROM authenticated;
REVOKE ALL ON TABLE public.drug_baskets FROM authenticated;
REVOKE ALL ON TABLE public.drug_basket_items FROM authenticated;
REVOKE ALL ON TABLE public.saved_calculator_results FROM authenticated;
REVOKE ALL ON TABLE public.provider_comparisons FROM authenticated;
REVOKE ALL ON TABLE public.provider_comparison_items FROM authenticated;
REVOKE ALL ON TABLE public.insurance_research_wallets FROM authenticated;
REVOKE ALL ON TABLE public.research_sessions FROM authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.insurance_user_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.saved_providers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.drug_baskets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.drug_basket_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.saved_calculator_results TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.provider_comparisons TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.provider_comparison_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.insurance_research_wallets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.research_sessions TO authenticated;

COMMIT;
