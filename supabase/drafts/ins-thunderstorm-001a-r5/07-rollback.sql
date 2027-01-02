-- INS-THUNDERSTORM-001A-R5 rollback
-- Status: NOT APPLIED. NOT AUTHORIZED.
-- Before running this file, set INS_THUNDERSTORM_001A_DISCOVERY_PROJECTION off
-- and deploy that build. The flag-off application does not read these tables,
-- so dropping them preserves existing profile robots: noIndex from verified only.
-- Verify that application behavior before removing the schema.
-- This file does not rewrite stored license text, the verified flag, slug, or id.
-- It does not drop a column from public.providers.
-- Required privilege: table owner.
-- Expected lock: ACCESS EXCLUSIVE on the projection tables.
-- Dropping provider_discovery_membership also locks public.providers
-- because of the foreign key. A long reader can hold that lock until
-- lock_timeout. On SQLSTATE 55P03, stop. Do not raise lock_timeout.
-- On SQLSTATE 57014, stop. Do not raise statement_timeout.
-- Run with autocommit. Do not wrap this file in a transaction.

SET lock_timeout = '3s';
SET statement_timeout = '15s';

DROP TRIGGER IF EXISTS r5_refresh_dfs_producer ON public.dfs_producers;
DROP TRIGGER IF EXISTS r5_refresh_dfs_promotion ON public.dfs_provider_promotions;
DROP TRIGGER IF EXISTS r5_refresh_tdi_producer ON public.tdi_producers;
DROP TRIGGER IF EXISTS r5_refresh_tdi_promotion ON public.tdi_provider_promotions;
DROP TRIGGER IF EXISTS r5_refresh_nv_producer ON public.nv_producers;
DROP TRIGGER IF EXISTS r5_refresh_nv_promotion ON public.nv_provider_promotions;
DROP TRIGGER IF EXISTS r5_refresh_odi_producer ON public.odi_producers;
DROP TRIGGER IF EXISTS r5_refresh_odi_promotion ON public.odi_provider_promotions;
DROP TRIGGER IF EXISTS r5_refresh_ms_producer ON public.ms_producers;
DROP TRIGGER IF EXISTS r5_refresh_ms_promotion ON public.ms_provider_promotions;
DROP TRIGGER IF EXISTS r5_refresh_vt_producer ON public.vt_producers;
DROP TRIGGER IF EXISTS r5_refresh_vt_promotion ON public.vt_provider_promotions;
DROP TRIGGER IF EXISTS r5_refresh_provider_verified ON public.providers;

DROP TABLE IF EXISTS public.provider_discovery_projection_status;
DROP TABLE IF EXISTS public.provider_discovery_backfill_cursor;
DROP TABLE IF EXISTS public.provider_discovery_membership;

DROP FUNCTION IF EXISTS public.r5_refresh_provider_verified();
DROP FUNCTION IF EXISTS public.r5_retire_provider_membership(uuid, text);
DROP FUNCTION IF EXISTS public.r5_refresh_source_row();
DROP FUNCTION IF EXISTS public.r5_refresh_provider_membership(uuid, text);
DROP FUNCTION IF EXISTS public.r5_backfill_next_batch(text);
DROP FUNCTION IF EXISTS public.r5_fold_license_numbers(jsonb, text);
DROP FUNCTION IF EXISTS public.r5_discovery_class(text, text[], text[], text);
