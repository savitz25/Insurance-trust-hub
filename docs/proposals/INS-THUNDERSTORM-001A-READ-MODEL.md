# INS-THUNDERSTORM-001A read-model proposal

Status: proposal only. Do not execute this SQL in production. No migration file is included.

## Why

General-agency discovery, counts, and pagination have to use one predicate before `range()`. The app policy in `lib/national/classification/discovery-policy.ts` can do that for rows already in memory. Live PostgREST cannot.

`expressibleGeneralAgencyOrClause` is the positive class allow-list. It is not applied to `getProviders` or hub counts. Florida promotion stores a line of authority in `licenses[].type` (`lib/dfs/promote.ts`), not the class `AGENCY LICENSE`, so that allow-list would drop current Florida agencies. It also does not cover:

- Nevada core qualifications that exist only in description or notes, not as a `license_info.licenses[].type`.
- Ohio license classes still stored as one semicolon string, such as `Limited Lines; Major Lines`, instead of one entry per token.
- Case or whitespace variants of an otherwise known class.
- Exact license lookup when the stored number differs by case or internal spaces. Containment can see every license entry, but it cannot fold case inside JSON.
- Hub inventory counts. `exactStructuredProviderCount` stays `verified` plus `states_licensed` because a wide JSON `or` on that cached count has returned SQLSTATE 57014. Hub pages that only filter `verified` can still list held Nevada non-resident firms and Mississippi or Vermont producer rows. Do not post-filter those pages after `range()`.

## Minimal change

Add a generated or maintained text column, `providers.discovery_class`, with values `agency`, `title`, `excluded`, and `held`. Maintain it in the database with the same token rules as `decideDiscovery`, or recompute it in the import/promote path and backfill offline. Index `(verified, discovery_class)` and `(discovery_class, states_licensed)`.

Directory and hub reads then become:

```sql
where verified = true
  and discovery_class = 'agency'
```

Counts and `range()` use that predicate. No JSON `or` on the hot count.

Add `providers.license_numbers_folded text[]`, each stored license number after case and whitespace folding with leading zeros kept. Exact lookup is array equality against the folded query, for every stored license, including held and excluded rows. That path does not also require `discovery_class = 'agency'`.

## Backfill

Recompute from `license_info.licenses[]` plus, for Nevada, a qualification token only when that token is already stored on the row. Do not infer a class from `providers.categories` or from the legal name. Ohio rows whose later tokens were dropped at import stay `held` until the source file is imported again and each token is stored. Do not update production as part of this candidate.

## Explicitly deferred

Dedicated surplus-lines discovery. Sitemap expansion. A second identity merge for licenses that share an NPN.
