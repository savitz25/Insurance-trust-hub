# INS-THUNDERSTORM-001A-R3 read model

Status: NOT AUTHORIZED. Proposal only. Do not execute the SQL in this document. Do not add a database migration. Do not backfill, merge, or deploy from this candidate.

The in-memory policy in `lib/national/classification/discovery-policy.ts` remains the eligibility rule until this projection is authorized. Live directory, hub, and count queries stay on the current Florida predicate. `expressibleGeneralAgencyOrClause` stays unused. Sitemap provider URLs stay empty.

`DISCOVERY_POLICY_VERSION` is `ins-thunderstorm-001a-r3.3`. Head-count cache keys `provider-structured-head-count-v2` and `provider-state-head-count-v2` include it. B5 `stateDirectoryEligibilityPolicy` must append `discovery-policy:${DISCOVERY_POLICY_VERSION}` before that cache is released. Do not bump `CLASSIFICATION_REGISTRY_VERSION`. Do not add a JSON or to those counts. Do not raise `statement_timeout`.

## Why a projection is required

Directory lists, hubs, counts, and pagination must apply one eligibility predicate before `range()`. PostgREST cannot run `decideDiscovery` per row. A JSON `or` over `license_info` is the wrong hot-path filter: Florida hub counts have already failed with SQLSTATE 57014.

For the validated Florida population, `dfs_producers.lines_of_authority` is the business license class. There is no `license_class` column on `dfs_producers`. Public `providers.license_info.licenses[].type` is a flattened copy and is not the classification source. `loa_observations.official_text` is not class evidence. `license_credentials` is not the classification route when a state promotion bridge exists. `providers.categories`, specialties, and legal name are not class evidence. Do not name-join.

A public type of `Health` does not mean the business class failed, and it does not establish InsuranceAgency. The profile stays indexable, uses WebPage structured data, and stays out of general-agency discovery until `discovery_class` is projected.

## Smallest projection

Add nullable columns on `public.providers`. Do not create a second eligibility service.

```sql
ALTER TABLE public.providers
  ADD COLUMN IF NOT EXISTS discovery_class text
    CHECK (
      discovery_class IS NULL
      OR discovery_class IN ('agency', 'title', 'excluded', 'held', 'unresolved')
    );

ALTER TABLE public.providers
  ADD COLUMN IF NOT EXISTS classification_evidence text
    CHECK (
      classification_evidence IS NULL
      OR classification_evidence IN ('class', 'loa_only', 'absent', 'ambiguous')
    );

ALTER TABLE public.providers
  ADD COLUMN IF NOT EXISTS license_numbers_folded text[];
```

`NULL` means the projection has not been written. It does not mean held. Positive `held` and positive `excluded` are noindex. `unresolved` keeps index eligibility, uses WebPage structured data, and does not use InsuranceAgency. Those three states stay distinguishable.

Mississippi and Vermont producer records are not written into `discovery_class`. The in-memory class is `producer`: indexable, outside provider sitemaps, schema null, label `Producer license on record`. Adjuster tokens stay `excluded`.

After authorization, general-agency lists, hubs, counts, and `range()` use:

```sql
WHERE verified = true
  AND discovery_class = 'agency'
```

Exact license lookup uses `license_numbers_folded` and does not also require `discovery_class = 'agency'`. Held, excluded, and unresolved rows stay reachable by exact name and exact license. The folded key is uppercase with whitespace removed. Punctuation and leading zeros stay. `000123` does not match `123`. `L 125571` matches `L125571`. `L-125571` does not. A punctuation collision is reported and does not select an entity.

The live sitemap array stays `[]`.

## Linkage

Accept a class only from the one state promotion bridge. Do not fall back to NPN, a natural key, a name, or a raw-import row.

1. Florida. `dfs_provider_promotions` is unique on `producer_id` and unique on `provider_id`. `source_record_id` is `dfs_producers.id` through that promotion. It is not an individual `dfs_license_raw` row. The class input is `dfs_producers.lines_of_authority` on that row.
2. Ohio. `odi_provider_promotions` is the same 1:1 shape. The class input is `odi_producers.license_types` and `qualifications` already loaded. A semicolon inside one array element is split in policy. Do not re-import when those columns are populated.
3. Nevada. `nv_provider_promotions` is the same 1:1 shape. The class input is `nv_producers.firm_license_type`, `license_types`, and `qualifications` already loaded. The first qualification entry is the firm license type, not a product line. Resident producer firms are agencies without a product qualification. A non-resident firm with a core qualification is an agency. Limited qualifications only are excluded, not agency. A non-resident firm with no product qualification stays held.
4. Texas. One manual record needs separate evidence. Do not invent its id and do not auto-classify it.

If the promotion link is missing, leave `discovery_class` NULL and report the provider. Do not name-match it.

### Writes the projection is expected to match

This candidate has not executed the projection. There is no measured live delta. The authorized population is:

| Label | Records | Write |
| --- | --- | --- |
| Eligible agencies | 120851 | `agency` / `class` |
| Title records | 4044 | `title` / `class` |
| Excluded records | 44112 | `excluded` / `class` |
| Held records | 9 | `held` / `class` |

held records: 9
| Mississippi and Vermont producer records preserved separately | 855 | no `discovery_class` write |

Title Direct Operations and title plants are held, not title. The 855 producer records are not inside the four buckets. An earlier per-state narrative does not add up to 120851, 4044, or 44112. Held 9 is the figure this projection must match. Do not invent a composition for the larger agency, title, or excluded totals.

`unresolved` is not a write for a row whose source class resolves. Public flattened text stays unresolved in the app until the column exists. Ambiguous links stay NULL. Do not pick a winner. Do not noindex a row only because the projection has not been written.

## Corrected title scope

Texas title eligibility is Title Agency only. `Title Direct Operations` is a known class and is not title eligibility. Nevada title eligibility is Resident Title Agency and Non-Resident Title Agency only. `Non-Resident Title Plant` is not title eligibility. Neither label becomes an agency class. The classification registry still lists the wider sets. This proposal does not change registry flags, `identityKeyFor`, or `CLASSIFICATION_REGISTRY_VERSION`.

## Read-only preflight

The exact statements are in `docs/proposals/INS-THUNDERSTORM-001A-READ-MODEL.sql`. They are selects. This candidate does not run them and does not load production credentials.

Run them later as a service-role session, one statement at a time. On SQLSTATE 57014, stop and narrow the predicate. Do not raise `statement_timeout`. Do not scan `license_info` for the public hub count.

## Indexes and the hot count

Add these only with the authorized migration, outside a transaction, because `CONCURRENTLY` cannot run inside the migration runner:

```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_providers_discovery_class_verified
  ON public.providers (discovery_class)
  WHERE verified = true AND discovery_class IS NOT NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_providers_license_numbers_folded
  ON public.providers USING GIN (license_numbers_folded);
```

`states_licensed` already has a GIN index. The agency count is `verified`, `discovery_class = 'agency'`, and the existing state array predicate. Do not add a JSON `or` to `exactStructuredProviderCount`, `provider-structured-head-count-v2`, or `provider-state-head-count-v2`. Run `EXPLAIN` on one Florida hub count before switching `getProviders` or `countVerifiedForCounties`. If the plan is still a wide JSON filter, do not ship the predicate change.

## What the app does before the column exists

`decideDiscovery` classifies authoritative source tokens. Florida person-grain TYCL is `unresolved`, indexable, WebPage, and not InsuranceAgency. Empty tokens are `unresolved`. A known business class still decides agency, title, excluded, or held. Unmapped text such as `NOT A REAL CLASS` and `CREDIT UNION CHARTER` stays held and noindex when it is the authoritative token.

`decideFromProvider` does not treat Florida public license text as the DFS class. Those profiles stay unresolved and indexable, with WebPage structured data, until `discovery_class` is projected. Ohio and Nevada public profiles still classify the tokens promotion already copied from staged source columns.

## Parity tests

Covered without a database, in `scripts/check-ins-thunderstorm-001a.ts`:

- Title Agency is title. Title Direct Operations is held, not title, not agency.
- The two Nevada title agency classes are title. Non-Resident Title Plant is held, not title.
- An approved title class still wins when an unapproved title label is also present.
- The first Nevada qualification is not a product line. Limited-only non-resident firms are excluded. A non-resident firm with no product qualification is held.
- Florida `Health` is unresolved, not general-agency discovery, indexable, WebPage, and sitemap ineligible.
- `AGENCY LICENSE` plus `Health` stays agency and presents only `AGENCY LICENSE`.
- A public Florida profile does not become an agency from flattened license text.
- Authoritative `CREDIT UNION CHARTER` stays held. The saved slug and id do not change.
- Mississippi and Vermont producer records stay indexable, outside sitemaps, and do not emit InsuranceAgency or an Agency specialty. Adjusters stay excluded.
- Exact license match keeps punctuation and leading zeros. `L-125571` does not match `L125571`.
- Live `consumerDiscoveryLicenseOrClause` is unchanged. `queries.ts` does not call the unused allow-list.
- Sitemap providers stay `[]`.

## Future imports

Florida promotion keeps passing `lines_of_authority` into `decideDiscovery`, because that array is the business class for this population. Ohio and Nevada promotion keep reading the staged columns already loaded. Do not select a raw-import row and do not re-import to recover a class those columns already hold. A later refresh recomputes `discovery_class` from the promotion bridge. It must not recompute it from `providers.categories`, a legal name, or NPN.

## Rollback

The app in this candidate does not read the new columns. Dropping them restores the previous physical schema.

```sql
DROP INDEX CONCURRENTLY IF EXISTS public.idx_providers_license_numbers_folded;
DROP INDEX CONCURRENTLY IF EXISTS public.idx_providers_discovery_class_verified;
ALTER TABLE public.providers DROP COLUMN IF EXISTS license_numbers_folded;
ALTER TABLE public.providers DROP COLUMN IF EXISTS classification_evidence;
ALTER TABLE public.providers DROP COLUMN IF EXISTS discovery_class;
```

Do not update `license_info`, `verified`, slug, or id as part of rollback. Directory SQL stays on the current Florida predicate if the predicate switch has not shipped. If a later release did switch the predicate, revert that application change in the same rollback. Do not leave queries filtering on a dropped column.

## Production authorization

Required before any schema change, index build, backfill, or predicate switch:

- Written Founder authorization for this read model on the Insurance production database.
- The preflight label counts match 120851 agencies, 4044 title records, 44112 excluded records, 9 held records, and 855 Mississippi and Vermont producer records preserved separately.
- A reviewed sample of any provider whose promotion link is missing. No arbitrary source match may be added to clear that list.
- `EXPLAIN` for one Florida hub count on the new predicate, with no timeout increase.
- Confirmation that sitemap provider URLs stay empty and that no bulk noindex is included.

This candidate does not satisfy that gate. Production changes: none.
