-- INS-THUNDERSTORM-001A-R4 indexes
-- Status: NOT APPLIED. NOT AUTHORIZED.
-- Run this file alone, with autocommit. Do not wrap it in a transaction.
-- CREATE INDEX CONCURRENTLY cannot run inside a transaction block.
-- statement_timeout is not set here. A cancelled build can leave indisvalid false.
-- Recover that index from 04-index-verify.sql. Do not raise lock_timeout.
-- On SQLSTATE 55P03, stop.
-- Expected lock: ShareUpdateExclusiveLock on provider_discovery_membership.
-- providers is not locked for the index build.

SET lock_timeout = '3s';

CREATE INDEX CONCURRENTLY IF NOT EXISTS provider_discovery_membership_agency_jurisdiction_idx
  ON public.provider_discovery_membership (jurisdiction, provider_id)
  WHERE discovery_class = 'agency';

CREATE INDEX CONCURRENTLY IF NOT EXISTS provider_discovery_membership_class_idx
  ON public.provider_discovery_membership (jurisdiction, discovery_class);
