# INS-THUNDERSTORM-001A-R5 read model

Status: NOT AUTHORIZED. Proposal only. Do not execute the SQL in this document. Do not add a database migration. Do not backfill, merge, or deploy from this candidate. No production activation is authorized.

The in-memory policy in `lib/national/classification/discovery-policy.ts` remains the eligibility rule until the membership projection is authorized. Live directory, hub, and count queries stay on the current Florida predicate while `INS_THUNDERSTORM_001A_DISCOVERY_PROJECTION` is unset. `expressibleGeneralAgencyOrClause` stays unused. Sitemap provider URLs stay empty.

`DISCOVERY_POLICY_VERSION` is `ins-thunderstorm-001a-r6`. Head-count cache keys `provider-structured-head-count-v2` and `provider-state-head-count-v2` include it. `stateDirectoryEligibilityPolicy` appends `discovery-policy:ins-thunderstorm-001a-r6`. `STATE_DIRECTORY_CACHE_RELEASED` stays false. Directory-result caching stays disabled. Do not bump `CLASSIFICATION_REGISTRY_VERSION`. Do not add a JSON or to those counts. Do not raise `statement_timeout`.

## Robots gate

Profile robots stay `noIndex: !verified` while the classification projection is absent, incomplete, unverified, or disabled. Merging this application code does not activate `decideFromProvider` as the robots determination. The second term is `discoveryRobotsNoIndex`, and that term is false unless the server flag equals `authorized` and the membership read returns status `ready` with no index-eligible membership. A missing table, empty rows, RLS denial, or query error preserves the existing robots behavior.

The flag is read only on the server. It is not a `NEXT_PUBLIC` variable. This candidate does not set it. The status row authorizes activation only when `backfill_completed_at`, `counts_verified_at`, `access_granted_at`, `refresh_installed_at`, and `final_verified_at` are all set for this policy version. Backfill alone does not. Count verification before refresh does not. Final verification runs only after refresh protection is installed.

## Why a projection is required

Directory lists, hubs, counts, and pagination must apply one eligibility predicate before `range()`. PostgREST cannot run `decideDiscovery` per row. A JSON `or` over `license_info` is the wrong hot-path filter: Florida hub counts have already failed with SQLSTATE 57014.

For the validated Florida population, `dfs_producers.lines_of_authority` is the business license class. There is no `license_class` column on `dfs_producers`. Public `providers.license_info.licenses[].type` is a flattened copy and is not the classification source. `loa_observations.official_text` is not class evidence. `license_credentials` is not the classification route when a state promotion bridge exists. `providers.categories`, specialties, and legal name are not class evidence. Do not name-join.

A public type of `Health` does not mean the business class failed, and it does not establish InsuranceAgency. The profile stays indexable, uses WebPage structured data, and stays out of general-agency discovery until a ready membership projection says otherwise. Missing projection data must not noindex a verified profile.

## Smallest projection

One global `providers.discovery_class` column cannot express a provider that is an agency in one state and a producer in another. The smallest valid projection is `public.provider_discovery_membership`, keyed by `provider_id` and `jurisdiction`. NULL and absent rows mean not projected. They do not mean held.

Executable files, all NOT APPLIED, are under `supabase/drafts/ins-thunderstorm-001a-r5/`. The R4 drafts stay in the tree as the frozen audit input. Do not add a migration from this candidate.

Membership classes are `agency`, `title`, `excluded`, `held`, `unresolved`, and `producer`. Positive `held` and positive `excluded` may noindex only after the flag is authorized and every membership for that provider is held or excluded. One `agency`, `title`, `producer`, or `unresolved` membership keeps the profile index-eligible. `unresolved` uses WebPage structured data and does not use InsuranceAgency.

Mississippi and Vermont producer memberships use `producer`: indexable, outside provider sitemaps, schema null, label `Producer license on record`. Adjuster tokens stay `excluded`.

After a separate authorization, Florida, Texas, Nevada, and Ohio general-agency lists use an inner membership filter on `discovery_class = 'agency'` and that jurisdiction, before `range()`. Mississippi and Vermont browse uses `discovery_class = 'producer'`, with a producer label and a producer count. Those rows are not qualified general agencies and are not part of the 120851 agency memberships. A national browse with no state, and any ZIP browse, keeps the existing license predicate. Those reads do not inner-join a membership, so a provider outside the six projected jurisdictions stays listed. Exact license lookup does not also require an agency membership. Held, excluded, title, and producer rows stay reachable by exact name and exact license. The folded key is uppercase with whitespace removed. Punctuation and leading zeros stay. `000123` does not match `123`. `L 125571` matches `L125571`. `L-125571` does not. A punctuation collision is reported and does not select an entity.

The live sitemap array stays `[]`.

## Linkage

Accept a class only from the one state promotion bridge. Do not fall back to NPN, a natural key, a name, or a raw-import row.

1. Florida. `dfs_provider_promotions` is unique on `producer_id` and unique on `provider_id`. `source_record_id` is `dfs_producers.id` through that promotion. It is not an individual `dfs_license_raw` row. The class input is `dfs_producers.lines_of_authority` on that row.
2. Ohio. `odi_provider_promotions` is the same 1:1 shape. The class input is `odi_producers.license_types` and `qualifications` already loaded. A semicolon inside one array element is split in policy. Do not re-import when those columns are populated.
3. Nevada. `nv_provider_promotions` is the same 1:1 shape. The class input is `nv_producers.firm_license_type`, `license_types`, and `qualifications` already loaded. The first qualification entry is the firm license type, not a product line. Resident producer firms are agencies without a product qualification. A non-resident firm with a core qualification, including Health and Var. Annuities/Var. Life, is an agency. Limited qualifications only are excluded, not agency. A non-resident firm with no product qualification stays held.
4. Texas. `tdi_provider_promotions` is the same 1:1 shape. The class input is `tdi_producers.license_types`. Title eligibility is Title Agency only.
5. Mississippi and Vermont. `ms_provider_promotions` and `vt_provider_promotions` supply producer memberships. They are not general-agency discovery.

If the promotion link is missing, write no membership row and report the provider. Do not name-match it.

### Approved manual exceptions

These three provider ids are the closed set. There is no general bypass.

- Opero / Menlo `c5f1e44f-8f30-4104-a49b-7ca721ad75ad`: Texas `agency` and Vermont `producer` only. This does not classify California, Idaho, or any other jurisdiction. The Menlo test fixture id is different and is not this record.
- BBS Insurance Inc `f6aaca46-793c-416c-a23e-bfd6a38213c9`: explicit hold. Data Pipeline resolved this id to Missouri only, license 8407824, agent. The census reports that fact and the stored `states_licensed` array. This candidate does not invent a membership or a promotion. Missouri stays out of the six-state projection and does not block that projection. Outside the four-state held census.
- 1ST WIN INSURANCE, LLC `83e94abe-2ce1-42b6-8455-ac88806ed514`: explicit hold. Data Pipeline resolved this id to Washington only, license 1241805, Insurance Producer. Washington stays out of the six-state projection and does not block that projection. Outside the four-state held census.

### Writes the projection is expected to match

This candidate has not executed the projection. There is no measured live delta. Counts below are memberships, not distinct providers. Distinct provider counts are reported and are not forced.

| Label | Memberships | Write |
| --- | ---: | --- |
| Florida agencies | 58638 | `FL` / `agency` |
| Texas agencies | 41202 | `TX` / `agency` |
| Nevada agencies | 16742 | `NV` / `agency` |
| Ohio agencies | 4269 | `OH` / `agency` |
| Eligible agency memberships | 120851 | `agency` |
| Title memberships | 4044 | `title` |
| Excluded memberships | 44112 | `excluded` |
| Held census, four states, excluding the two manual holds | 9 | `held` |
| Florida title | 2639 | `FL` / `title` |
| Florida excluded | 36768 | `FL` / `excluded` |
| Florida held | 1 | `FL` / `held` |
| Texas title | 830 | `TX` / `title` |
| Texas excluded | 5435 | `TX` / `excluded` |
| Texas held | 0 | `TX` / `held` |
| Nevada title | 127 | `NV` / `title` |
| Nevada excluded | 1377 | `NV` / `excluded` |
| Nevada held | 1 | `NV` / `held` |
| Ohio title | 448 | `OH` / `title` |
| Ohio excluded | 532 | `OH` / `excluded` |
| Ohio held | 7 | `OH` / `held` |

held records: 9

Unverified promoted providers are excluded from every cell above. Data Pipeline measured 629 such rows. The census reports them and does not add them to the approved cells.

| Mississippi producer memberships | 815 | `MS` / `producer` |
| Vermont producer memberships | 40 | `VT` / `producer` |
| Mississippi and Vermont producer records preserved separately | 855 | not general-agency discovery |

Title Direct Operations and Non-Resident Title Plant are excluded, not title, and not held. The 855 producer records are not inside the four buckets. Do not invent a composition to force a count. If a later count gate does not match, stop. Do not alter source rows.

## Corrected title scope

Texas title eligibility is Title Agency only. `Title Direct Operations` is excluded, not title eligibility. Nevada title eligibility is Resident Title Agency and Non-Resident Title Agency only. `Non-Resident Title Plant` is excluded, not title eligibility. An approved title class still wins when an excluded title label is also present. A known excluded class stays excluded unless a separate token is qualifying agency or approved title licensure. The classification registry still lists the wider sets. This proposal does not change registry flags, `identityKeyFor`, or `CLASSIFICATION_REGISTRY_VERSION`.

## Staged runbook

Preflight, then separately authorized DDL, then separately authorized indexes, then index verification, then bounded backfill, then count and performance verification, then an independently reviewed app switch behind the default-off feature flag, then post-release verification. The files are:

0. `00-production-census.sql` — read only, before any DDL. Approved cells and the unverified-promoted report.
1. `02-ddl.sql` — `provider_discovery_membership` and `final_verified_at`, bounded `lock_timeout`. RLS on. No anon policy. No GRANT.
2. `01-preflight.sql` — read only, after the classifier function exists.
3. `03-indexes.sql` — `CREATE INDEX CONCURRENTLY` outside a transaction.
4. `04-index-verify.sql` — validity check and invalid-index recovery. Drop an invalid index concurrently and recreate it. Do not `REINDEX` inside a transaction.
5. `05-backfill.sql` — idempotent batches of 2000, verified providers only, `ON CONFLICT`, stop on SQLSTATE 57014. The cursor compares UUIDs. It does not use an aggregate maximum.
6. `06-verify-counts.sql` — gates for every approved cell. Manual holds are reported separately from the held census of 9. This stamp is not activation.
7. `08-access-policy.sql` — column `SELECT` only, after count verification. `09-access-rollback.sql` reverses it.
8. `10-refresh.sql` — after access. A failed refresh raises and rolls back the source write. Moved, deleted, unverified, and authoritatively inactive rows cannot leave an agency membership.
9. `11-final-verify.sql` — after refresh. Stamps `final_verified_at` only when every gate is empty. Run it with autocommit.
10. `07-rollback.sql` — bounded `lock_timeout`. Drops the new relations only after the flag is off and that build is deployed.

On SQLSTATE 57014, stop. Do not raise `statement_timeout`. On lock wait SQLSTATE 55P03, stop. Do not raise `lock_timeout`. Required privilege for DDL is the table owner or a role with `CREATE` on `public`. Backfill needs `INSERT` and `UPDATE` on the new table and `SELECT` on the promotion bridges. Expected lock on DDL is `ACCESS EXCLUSIVE` on the new table only. `providers` is not altered.

## Read-only preflight

The review selects are also in `docs/proposals/INS-THUNDERSTORM-001A-READ-MODEL.sql`. The executable preflight is `supabase/drafts/ins-thunderstorm-001a-r5/01-preflight.sql`. The read-only census before DDL is `supabase/drafts/ins-thunderstorm-001a-r5/00-production-census.sql`. They are selects. This candidate does not run them against production and does not load production credentials.

## What the app does before the projection is authorized

`decideDiscovery` classifies authoritative source tokens. Florida person-grain producer TYCL such as `Health` is `unresolved`, indexable in memory, WebPage, and not InsuranceAgency. Known non-core classes, including managing general agent, reinsurance intermediary, limited lines, warranty, adjusting firms, and bail bond agency, are `excluded`. Empty Ohio license arrays are `held`. Empty tokens in the other approved states stay `unresolved`. Unmapped text such as `NOT A REAL CLASS`, `L129848`, and `CREDIT UNION CHARTER` stays held. A Nevada non-resident firm with no qualifying line stays held. Nevada limited-only firms, including Limited Portable Electronics, Limited Travel Baggage, Personal Property Storage, Limited Rental Car, Limited Credit, and Limited Crop, are `excluded`. In-memory `indexable: false` does not change profile robots while the flag is off or the projection is absent.

`decideFromProvider` does not treat Florida public license text as the DFS class. Those profiles stay unresolved for presentation, with WebPage structured data. Ohio's generic `Agency` label and a Nevada firm with no product qualification must not noindex a profile while the projection is missing or the flag is off. A verified agency or title membership in one jurisdiction is not noindexed because another membership is producer, excluded, or held.

## Parity tests

Covered without a database, in `scripts/check-ins-thunderstorm-001a.ts`:

- Title Agency is title. Title Direct Operations is excluded, not title, not agency, not held.
- The two Nevada title agency classes are title. Non-Resident Title Plant is excluded, not title.
- An approved title class still wins when an excluded title label is also present.
- Health and Var. Annuities/Var. Life are Nevada core qualifications. Limited-only non-resident firms are excluded. A non-resident firm with no product qualification is held.
- The first Nevada qualification is not a product line.
- Florida `Health` is unresolved, not general-agency discovery, indexable, WebPage, and sitemap ineligible.
- `AGENCY LICENSE` plus `Health` or `SERVICE WARRANTY` stays agency.
- A public Florida profile does not become an agency from flattened license text.
- Authoritative `CREDIT UNION CHARTER` stays held. The saved slug and id do not change.
- Mississippi and Vermont producer records stay indexable, outside sitemaps, and do not emit InsuranceAgency or an Agency specialty. Adjusters stay excluded.
- Exact license match keeps punctuation and leading zeros. `L-125571` does not match `L125571`.
- Live `consumerDiscoveryLicenseOrClause` is unchanged while the flag is off. `queries.ts` does not call the unused allow-list.
- Flag off, including held and excluded in-memory decisions, Ohio generic Agency, missing Nevada qualifications, and a missing projection, does not add profile noindex.
- Sitemap providers stay `[]`.

## Future imports

Florida promotion keeps passing `lines_of_authority` into `decideDiscovery`, because that array is the business class for this population. Ohio and Nevada promotion keep reading the staged columns already loaded. Do not select a raw-import row and do not re-import to recover a class those columns already hold. A later refresh recomputes membership from the promotion bridge. It must not recompute it from `providers.categories`, a legal name, or NPN.

## Rollback

Turn the feature flag off and deploy that build before dropping the table. With the flag off, the application does not read `provider_discovery_membership`, so dropping it preserves existing robots. The rollback does not update `license_info`, `verified`, slug, or id, and it does not drop a column from `providers`. Directory SQL stays on the current Florida predicate while the flag is off. Verify that application rollback compatibility before removing the schema.

## Production authorization

Required before any schema change, index build, backfill, flag activation, or predicate switch:

- Written Founder authorization for this read model on the Insurance production database.
- The preflight and post-backfill gates match 58638 Florida, 41202 Texas, 16742 Nevada, and 4269 Ohio agency memberships; 120851 eligible agencies; 4044 title records; 44112 excluded records; held records: 9 inside the four-state census; and 855 Mississippi and Vermont producer records preserved separately (815 and 40).
- BBS and 1ST WIN reported separately. Their jurisdictions come from preflight, not from an invented state.
- A reviewed sample of any provider whose promotion link is missing. No arbitrary source match may be added to clear that list.
- `EXPLAIN` for one Florida hub count on the membership predicate, with no timeout increase.
- Indexing-impact acceptance before the flag may be set to `authorized`.
- Confirmation that sitemap provider URLs stay empty and that no bulk noindex is included.

This candidate does not satisfy that gate. The flag stays off. Production changes: none.
