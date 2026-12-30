-- NOT APPLIED
-- ROLLBACK for INS-MTH-ACCOUNTS-001 grant drafts.
-- Do not run against production or any hosted database.
-- Restores table ALL to anon and authenticated, and EXECUTE on handle_new_insurance_user()
-- to PUBLIC, anon, and authenticated.

BEGIN;

GRANT ALL ON TABLE public.insurance_user_profiles TO anon;
GRANT ALL ON TABLE public.saved_providers TO anon;
GRANT ALL ON TABLE public.drug_baskets TO anon;
GRANT ALL ON TABLE public.drug_basket_items TO anon;
GRANT ALL ON TABLE public.saved_calculator_results TO anon;
GRANT ALL ON TABLE public.provider_comparisons TO anon;
GRANT ALL ON TABLE public.provider_comparison_items TO anon;
GRANT ALL ON TABLE public.insurance_research_wallets TO anon;
GRANT ALL ON TABLE public.research_sessions TO anon;

GRANT ALL ON TABLE public.insurance_user_profiles TO authenticated;
GRANT ALL ON TABLE public.saved_providers TO authenticated;
GRANT ALL ON TABLE public.drug_baskets TO authenticated;
GRANT ALL ON TABLE public.drug_basket_items TO authenticated;
GRANT ALL ON TABLE public.saved_calculator_results TO authenticated;
GRANT ALL ON TABLE public.provider_comparisons TO authenticated;
GRANT ALL ON TABLE public.provider_comparison_items TO authenticated;
GRANT ALL ON TABLE public.insurance_research_wallets TO authenticated;
GRANT ALL ON TABLE public.research_sessions TO authenticated;

GRANT EXECUTE ON FUNCTION public.handle_new_insurance_user() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.handle_new_insurance_user() TO anon;
GRANT EXECUTE ON FUNCTION public.handle_new_insurance_user() TO authenticated;

COMMIT;
