/**
 * Consumer directory license-class filter.
 * Warranty-only and adjusting-only rows are not insurance-agency discovery.
 * Dual-licensed entities that also hold a genuine AGENCY LICENSE stay published.
 * Direct /providers/[slug] and stored regulatory data are untouched.
 */
import { lookupClassification } from '@/lib/national/classification/registry';
import {
  exactLicenseKey,
  EXPRESSIBLE_GENERAL_AGENCY_TYPES,
  looksLikeExactLicense,
  NV_CORE_QUALIFICATION_TYPES,
  NV_NONRESIDENT_PRODUCER_FIRM_TYPE,
} from '@/lib/national/classification/discovery-policy';

const FL_DFS = 'florida_dfs';

/** FL DFS raw types classified as warranty associations (not agencies). */
export const DISCOVERY_WARRANTY_LICENSE_TYPES = [
  'SERVICE WARRANTY',
  'AUTOMOBILE WARRANTY',
  'HOME WARRANTY',
] as const;

/** FL DFS raw types classified as claims adjusting firms (not agencies). */
export const DISCOVERY_ADJUSTING_LICENSE_TYPES = [
  'PUBLIC ADJUSTING FIRM',
  'INDEPENDENT ADJUSTING FIRM',
] as const;

export type DiscoveryLicenseBucket = 'agency' | 'warranty' | 'adjusting' | 'other';

export function discoveryLicenseBucket(
  rawType: string | null | undefined
): DiscoveryLicenseBucket {
  const t = String(rawType || '').trim();
  if (!t) return 'other';
  const entry = lookupClassification({
    jurisdiction: 'FL',
    sourceDataset: FL_DFS,
    rawType: t,
  });
  if (entry.coreAgencyEligible || entry.productClass === 'core_agency') return 'agency';
  if (entry.productClass === 'warranty_service' || entry.denominatorEligibility === 'warranty_only') {
    return 'warranty';
  }
  if (entry.productClass === 'claims_service' || entry.denominatorEligibility === 'claims_only') {
    return 'adjusting';
  }
  return 'other';
}

export function shouldExcludeFromConsumerDiscovery(input: {
  licenseTypes?: Array<string | null | undefined> | null;
  allowAdjusting?: boolean;
}): boolean {
  const types = (input.licenseTypes || [])
    .map((t) => String(t || '').trim())
    .filter(Boolean);
  if (!types.length) return false;
  const buckets = types.map(discoveryLicenseBucket);
  if (buckets.includes('agency')) return false;
  if (buckets.includes('warranty')) return true;
  if (buckets.includes('adjusting') && !input.allowAdjusting) return true;
  return false;
}

/**
 * PostgREST `or=` value for jsonb containment of one license type.
 * Quotes the JSON so commas/spaces never split `or()` / `and()`.
 * Operator is `column.cs` or `column.not.cs` — never `not.column.cs`
 * (`not.` before the column is a logic-tree operator and yields PGRST100).
 */
export function licenseInfoContainsTypeClause(
  type: string,
  opts?: { negated?: boolean }
): string {
  const payload = JSON.stringify({ licenses: [{ type }] });
  const quoted = `"${payload.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  return opts?.negated
    ? `license_info.not.cs.${quoted}`
    : `license_info.cs.${quoted}`;
}

/**
 * Current directory predicate. Kept as-is on purpose.
 * Florida promotions store a line of authority in `licenses[].type`, not the
 * class `AGENCY LICENSE`, so a positive class allow-list would drop real
 * Florida agencies before a read model exists. Nevada qualifications and Ohio
 * semicolon classes are also not reliably stored as separate types.
 * See docs/proposals/INS-THUNDERSTORM-001A-READ-MODEL.md.
 * Do not post-filter a ranged page.
 */
export function consumerDiscoveryLicenseOrClause(opts?: {
  allowAdjusting?: boolean;
}): string {
  const excluded: string[] = [...DISCOVERY_WARRANTY_LICENSE_TYPES];
  if (!opts?.allowAdjusting) {
    excluded.push(...DISCOVERY_ADJUSTING_LICENSE_TYPES);
  }
  const notExcluded = excluded
    .map((type) => licenseInfoContainsTypeClause(type, { negated: true }))
    .join(',');
  return [
    'license_info.is.null',
    licenseInfoContainsTypeClause('AGENCY LICENSE'),
    `and(${notExcluded})`,
  ].join(',');
}

/**
 * Expressible subset of the discovery policy. Not applied to live counts or
 * pages. Safe only after `discovery_class` is stored.
 */
export function expressibleGeneralAgencyOrClause(opts?: {
  allowAdjusting?: boolean;
}): string {
  const parts: string[] = EXPRESSIBLE_GENERAL_AGENCY_TYPES.map((type) =>
    licenseInfoContainsTypeClause(type)
  );
  const coreQuals = NV_CORE_QUALIFICATION_TYPES.map((type) =>
    licenseInfoContainsTypeClause(type)
  ).join(',');
  parts.push(
    `and(${licenseInfoContainsTypeClause(NV_NONRESIDENT_PRODUCER_FIRM_TYPE)},or(${coreQuals}))`
  );
  if (opts?.allowAdjusting) {
    for (const type of DISCOVERY_ADJUSTING_LICENSE_TYPES) {
      parts.push(licenseInfoContainsTypeClause(type));
    }
  }
  return parts.join(',');
}

export function licenseInfoContainsNumberClause(licenseNumber: string): string {
  const payload = JSON.stringify({ licenses: [{ license_number: licenseNumber }] });
  const quoted = `"${payload.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  return `license_info.cs.${quoted}`;
}

/** Exact license lookup skips the discovery allow-list so held rows remain reachable. */
export function exactLicenseSearchOrClause(query: string): string {
  const trimmed = query.trim();
  const variants = new Set<string>([trimmed, trimmed.toUpperCase()]);
  const exact = exactLicenseKey(trimmed);
  if (exact) variants.add(exact);
  const parts = [`name.ilike.${trimmed}`];
  for (const variant of variants) {
    parts.push(licenseInfoContainsNumberClause(variant));
  }
  return parts.join(',');
}

export function queryIsExactLicenseLookup(query: string): boolean {
  return looksLikeExactLicense(query);
}

/**
 * Exact name lookup. Only a quoted non-generic name skips the agency
 * membership filter so held, excluded, title, and producer rows still
 * resolve. Unquoted text stays an ordinary directory search.
 */
const GENERIC_DIRECTORY_TOKENS = new Set([
  'a',
  'an',
  'the',
  'and',
  'insurance',
  'title',
  'company',
  'companies',
  'agency',
  'agencies',
  'agent',
  'agents',
  'firm',
  'firms',
]);

/** Generic browse text such as "insurance company" is not an identity lookup. */
export function isGenericDirectorySearch(query: string): boolean {
  const tokens = query
    .trim()
    .toLowerCase()
    .replace(/[.]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => GENERIC_DIRECTORY_TOKENS.has(token));
}

/**
 * Quoted text is an exact identity lookup. Unquoted text, including a legal
 * suffix such as "Smith Insurance LLC" or a generic phrase such as
 * "insurance company", stays an ordinary directory search.
 */
export function exactNameSearchText(query: string): string | null {
  const trimmed = query.trim();
  if (!trimmed || /[%_]/.test(trimmed)) return null;
  const quoted = /^"([^"]+)"$/.exec(trimmed);
  if (!quoted) return null;
  const name = quoted[1].trim();
  if (!name || /[%_]/.test(name) || isGenericDirectorySearch(name)) return null;
  return name;
}

export function publicAdjusterMatchOrClause(): string {
  return [
    'specialties.cs.{"Public Adjuster"}',
    licenseInfoContainsTypeClause('PUBLIC ADJUSTING FIRM'),
  ].join(',');
}

/**
 * PostgREST filter applied before pagination so the planned count and the page
 * use the same predicate. Public Adjuster specialty keeps adjusting firms.
 */
export function applyConsumerDiscoveryLicenseFilter<
  T extends { or: (filters: string) => T },
>(query: T, opts?: { allowAdjusting?: boolean }): T {
  return query.or(consumerDiscoveryLicenseOrClause(opts));
}
