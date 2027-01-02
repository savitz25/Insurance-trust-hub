# INS-THUNDERSTORM-001A-R4 runbook

Status: NOT APPLIED. NOT AUTHORIZED. No production activation.

The application flag `INS_THUNDERSTORM_001A_DISCOVERY_PROJECTION` stays unset. Profile robots remain `noIndex: !verified` until every stage below has passed and a separate authorization sets the flag to `authorized`.

Order:

1. Preflight. Run `01-preflight.sql` read only. Compare agency membership previews with Florida 58638, Texas 41202, Nevada 16742, and Ohio 4269. Read `states_licensed` for the Opero, BBS, and 1ST WIN ids. Distinct provider counts are reported and are not forced. Stop if the preview disagrees. Do not change source rows.
2. Separately authorized DDL. Run `02-ddl.sql`. `lock_timeout` is 3 seconds. On SQLSTATE 55P03, stop. Do not raise `lock_timeout`. On SQLSTATE 57014, stop. Do not raise `statement_timeout`.
3. Separately authorized indexes. Run `03-indexes.sql` with autocommit. `CREATE INDEX CONCURRENTLY` is outside a transaction.
4. Index verification. Run `04-index-verify.sql`. If `indisvalid` is false, drop that index concurrently and recreate it. Do not `REINDEX` inside a transaction.
5. Bounded backfill. Run `05-backfill.sql` in batches of 2000. Repeat until a batch writes 0 rows. On SQLSTATE 57014, stop. Do not raise `statement_timeout`.
6. Count and performance verification. Run `06-verify-counts.sql`. The membership gate is 58638, 41202, 16742, 4269, 120851, 4044, 44112, held records 9, 815, 40, and 855. BBS and 1ST WIN stay outside that held census. Run `EXPLAIN` on one Florida hub membership count. If the plan is unacceptable, stop. Do not add a JSON `or`. Do not raise `statement_timeout`.
7. Independently reviewed app switch. Deploy with the flag still off and confirm profile robots are unchanged. Only after indexing-impact acceptance may the flag be set to `authorized`. That activation is not part of this candidate.
8. Post-release verification. Confirm directory pages, counts, and profile robots agree, exact license search still returns held and excluded rows, and the provider sitemap stays empty.

Rollback: turn the flag off, deploy that build, confirm robots still use only `verified`, then run `07-rollback.sql`. Dropping the table while the flag is off does not change profile robots.

Privileges: DDL needs `CREATE` on `public` or ownership. Backfill needs `INSERT` and `UPDATE` on the new table and `SELECT` on the promotion bridges. The DDL file does not `GRANT` to `anon` or `authenticated`.

Expected locks: DDL takes `ACCESS EXCLUSIVE` on the new table and a brief lock on `providers` to record the foreign key. It does not rewrite `providers`. Index builds take `ShareUpdateExclusiveLock` on the new table. On SQLSTATE 55P03, stop.
