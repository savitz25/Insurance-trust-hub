# INS-THUNDERSTORM-001A discovery class read model

Status: draft. The SQL has not been run on any hosted database. Needs Supabase Security review and a separate approval.

| File in `supabase/drafts/` | Purpose |
| --- | --- |
| `ins-001a-discovery-class-preflight-NOT-APPLIED.sql` | One read-only SELECT. Compares live counts with the approved ones. |
| `ins-001a-discovery-class-forward-NOT-APPLIED.sql` | Creates and fills the read model in one transaction. |
| `ROLLBACK-ins-001a-discovery-class-NOT-APPLIED.sql` | Drops only those objects. |

## Objects

All are owned by `postgres`.

| Object | Type | anon / authenticated / service_role |
| --- | --- | --- |
| `public.provider_discovery_class` (`provider_id`, `class`, `state`) | table, RLS on, one read policy | SELECT only |
| `discovery_private` | schema | none, no USAGE |
| `discovery_private.license_class_map` | table | none |
| `discovery_private.reviewed_listing` | table | none |
| `discovery_private.provider_class_source` | view, `security_invoker` | none |
| `discovery_private.refresh_provider_discovery_class(integer, numeric)` | function, SECURITY INVOKER, `search_path = ''` | none, EXECUTE also revoked from PUBLIC |

Every default grant is revoked before SELECT is granted, and the forward file checks the result before it commits. No column of a `*_producers` table is exposed. `providers` and the source tables are not altered.

The primary key is `provider_id` alone. PostgREST then treats the class as a one-to-one embed and produces a plain join, which keeps the planned directory total usable. `(state, class, provider_id)` serves the state counts. `idx_providers_verified_name_id` serves the name order; it comes from an earlier draft migration, so the preflight gates on it.

## Classes

| Class | Lists and counts | Profile robots | Sitemap eligible | InsuranceAgency JSON-LD |
| --- | --- | --- | --- | --- |
| `agency` | yes | index | yes | yes |
| `title` | name search and the Title specialty | index | no | no |
| `neutral` (MS, VT) | lists and counts tied to a place, never the agency total | index | no | no |
| `excluded` | exact license, exact name, Public Adjuster view | noindex | no | no |
| `held` | exact license, exact name | noindex | no | no |

## Mapping

Tokens are split on `;`, NFKC-folded, trimmed, whitespace-collapsed, upper-cased, and matched whole. Anything unlisted is `held`. The full list is `lib/national/classification/discovery-class-map.ts`; the SQL seeds the same rows and `npm run check:ins-001a-read-model` fails when they differ.

| State | Source column | Agency | Title | Excluded |
| --- | --- | --- | --- | --- |
| FL | `dfs_producers.lines_of_authority` | AGENCY LICENSE | TITLE INS AGENCY - CORP OR FIRM, NONRESIDENT TITLE AGENCY | warranty, adjusting, MGA, reinsurance, bail, credit, travel, portable electronics, storage, and vehicle rental types |
| TX | `tdi_producers.license_types` | General Lines Agency, Life Agency, Pers Lines Prop and Cas Agency, County Mutual Agency | Title Agency, Title Direct Operations | every other listed TDI type |
| OH | `odi_producers.license_types` | Major Lines | Title, Title Insurance, Title Insurance Marketing Rep | limited lines, MGA, surplus, bail, navigator |
| NV | `nv_producers.firm_license_type`, `qualifications[2:]` | Resident Producer Firm; Non-Resident Producer Firm with a core line | title agency and title plant | surplus, MGA, consultant, reinsurance, viatical, adjuster |
| MS, VT | promotion row | none: `neutral` | none | none |

Precedence inside one source row: agency, then title, then held if any type is unlisted or missing, then excluded. A Nevada non-resident firm with no core line is held.

Florida class comes from `dfs_producers`. Where a source row id is carried (`provider_class_source.source_record_id`) it is the `*_producers.id`, never a `dfs_license_raw` id.

## Edge rules

- **Several states.** One row per provider. The best class wins (agency, title, neutral, held, excluded), then the lower state code. The row lists the provider only in the state that class was decided in; other entries in `states_licensed` add no listing. Each promotion table allows one row per provider, so two class sources are expected to be zero, and the preflight gates on zero.
- **No promotion row (3 verified rows).** Held, unless listed in `reviewed_listing` with a license entry that still matches the public row. Only `opero-labs-inc-6020106` is listed: Texas, license 3562061, agency. The other two become held, which makes their profiles noindex. The preflight names them so they can be reviewed first.
- **New provider before the next refresh.** No row: not listed, noindex. Refresh after every promotion run.

## Surfaces

These read the class source: `/directory` and its API, state and market hubs, hub and state counts, launch counts, Ask agency lists, Ask agency counts for one state or a comparison, specialist execution, profile robots and JSON-LD, and the per-state profile view.

Ask name lookup and line-of-authority lists still read the national credential graph. Those records are entities, not directory providers, and must stay findable by exact identity.

The provider sitemap array stays empty. `sitemapEligible` is now agency only, for when a provider sitemap is approved.

## Old and new app code

The app reads one row of the class table per instance per minute. Without the table, or with an empty one, it uses the predicate it used before. If the table disappears in between, the same request retries with that predicate. There is no environment flag. In fallback a profile keeps today's robots, and is never set to noindex from `license_info`, because Florida can store a line of authority there. Code from before this branch does not know the objects.

## Refresh

`SELECT discovery_private.refresh_provider_discovery_class();` as `postgres`, after each promotion run and nightly. It writes only changed rows, in one statement. It refuses when no agency is left or when agencies would fall by more than 2 percent; a reviewed larger change passes `p_max_drop`. No schedule is created by these files.

Hub and state counts are cached for an hour, so they can trail the lists by that long after a refresh.

## Order of work

1. Run the preflight. Every `gate` row must be ok.
2. Run the forward file, then `ANALYZE public.provider_discovery_class`.
3. Deploying the app before or after the forward file are both safe.
4. Rollback at any time. It changes no provider or source row.
