# INS-THUNDERSTORM-001A-R6 runbook

Status: NOT APPLIED. NOT AUTHORIZED. Do not run these files against production from the candidate. The feature flag stays off. Provider sitemap URLs stay empty.

Policy version: `ins-thunderstorm-001a-r6`.

Approved published memberships, verified providers only:

| State | Agency | Title | Excluded | Held |
| --- | ---: | ---: | ---: | ---: |
| FL | 58638 | 2639 | 36768 | 1 |
| TX | 41202 | 830 | 5435 | 0 |
| NV | 16742 | 127 | 1377 | 1 |
| OH | 4269 | 448 | 532 | 7 |
| Total | 120851 | 4044 | 44112 | 9 |

Mississippi 815 and Vermont 40 stay neutral producers. Unresolved is 0 in each of the six states. held records: 9. Unverified promoted rows are excluded from those cells. Data Pipeline measured 629 such rows. The census reports the actual side count and does not force 629.

BBS Insurance Inc `f6aaca46-793c-416c-a23e-bfd6a38213c9` is Missouri only, license 8407824, agent. 1ST WIN INSURANCE LLC `83e94abe-2ce1-42b6-8455-ac88806ed514` is Washington only, license 1241805, Insurance Producer. Opero `c5f1e44f-8f30-4104-a49b-7ca721ad75ad` stays a Texas agency and a Vermont producer. Do not invent a membership for Missouri or Washington. Those two holds do not block the six-state status.

0. Production census before any DDL. Run `00-production-census.sql` in a read-only transaction. It does not create a function, a table, or a row. It does not call `r5_discovery_class`. Stop if an approved cell is `fail`. The unverified-promoted section is a report, not an approved cell. Read `states_licensed` for the two holds. Do not invent a jurisdiction.
1. Classifier and empty tables. Run `02-ddl.sql`. It creates `r5_discovery_class` and the membership, cursor, and status tables. The status row has five stamps, including `final_verified_at`. It does not grant read access and it does not write provider rows.
2. Preflight. Run `01-preflight.sql` read only after the function exists. Verified providers only. The last statement returns a row when any approved cell disagrees, including title, excluded, held, and unresolved. Read Opero. Read the two holds. Read the NJ, NC, and MA published-provider counts. Those states keep the existing directory predicate. Stop if the preview disagrees. Do not change source rows.
3. Indexes. Run `03-indexes.sql` alone, with autocommit. Then run `04-index-verify.sql`. If `indisvalid` is false, run the commented `DROP INDEX CONCURRENTLY` for that index and recreate it. Do not `REINDEX` inside a transaction.
4. Backfill. Run `05-backfill.sql`. Repeat each `r5_backfill_next_batch` call until it returns 0. The cursor is the greatest provider id in the batch, by UUID order, not an aggregate. A batch advances even when every row is a manual conflict. Unverified providers are not written. A completed cursor returns 0 on the next call. `ON CONFLICT` does not replace `manual_exception`. After the six cursors are complete, run the manual statements and the backfill stamp in that same file. The backfill stamp requires the six cursors only. It does not set verification, access, refresh, or final verification.
5. Count verification. Run `06-verify-counts.sql`. Every cell in the table above is a hard stop, plus unresolved 0, Mississippi 815, Vermont 40, and 855. Also stop on an unverified membership of any class, a non-manual membership whose `source_record_id` is not the promotion's producer id, a missing promotion bridge, or a manual hold that lists an approved state and has no held membership. A hold whose stored states are only Missouri or Washington does not fail that stop. The file stamps `counts_verified_at` only when every gate is empty. That stamp is not activation.
6. Access policy. Separately authorize `08-access-policy.sql` only after `counts_verified_at` is set. It grants column `SELECT` to `anon` and `authenticated`. The source row id stays with the table owner. Classifier and backfill functions stay revoked from `anon`. The file stamps `access_granted_at` only when backfill and count verification are already stamped. Rollback is `09-access-rollback.sql`.
7. Refresh. Separately authorize `10-refresh.sql` after access is stamped. A missing, moved, or deleted promotion or source row retires the non-manual membership. An authoritative `license_status` of inactive, expired, revoked, suspended, or lapsed retires it. `unknown`, blank, and `active` do not. A change of `providers.verified` drops non-manual memberships when the provider is not verified, and refreshes the six jurisdictions when it becomes verified. This file does not set `providers.verified`. A refresh error is raised and rolls back the source write. The file stamps `refresh_installed_at` only. It does not stamp `final_verified_at`.
8. Final verification. Run `11-final-verify.sql` with autocommit after refresh is stamped. It clears `final_verified_at`, then stamps it only when refresh is installed and every gate in step 5 is still empty. A failed gate leaves the stamp null and raises `final verification failed`. Readiness is not available until this stamp is set.
9. Application switch. Keep `INS_THUNDERSTORM_001A_DISCOVERY_PROJECTION` unset. The directory uses the membership projection only when that value is exactly `authorized` and the status row matches `ins-thunderstorm-001a-r6` with all five stamps set. National browse and ZIP browse keep the existing predicate, so providers outside the six jurisdictions stay listed. Florida, Texas, Nevada, and Ohio membership browse is `agency`. Mississippi and Vermont membership browse is `producer`. Eligibility is applied before `range()`. Exact quoted name and exact license searches skip the membership filter. An unquoted search such as `insurance company` stays an ordinary search. A partial, stale, failed, or absent read does not noindex. Provider sitemap URLs stay empty.
10. Rollback of the schema is `07-rollback.sql`, and access rollback is `09-access-rollback.sql`. Set the flag off and deploy that build first. `07-rollback.sql` drops the verified-state trigger and `r5_refresh_provider_verified` with the other refresh objects. It does not change `providers.verified`.

No production activation is authorized by this runbook.
