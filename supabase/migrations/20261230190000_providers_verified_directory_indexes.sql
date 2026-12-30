-- INS-DIR-PERF-COUNT-001
-- Draft only. Do NOT apply via `supabase db push` / migrate.
-- CREATE INDEX CONCURRENTLY cannot run inside a transaction.
-- Founder: review and run this block in the Insurance Supabase SQL Editor.

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_providers_verified_name_id
  ON public.providers (name, id)
  WHERE verified = true;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_providers_verified_contact_zip
  ON public.providers (((contact -> 'address'::text) ->> 'zip'::text), name, id)
  WHERE verified = true;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_providers_verified_launch_county
  ON public.providers ((contact ->> 'launch_county_id'::text), name, id)
  WHERE verified = true;
