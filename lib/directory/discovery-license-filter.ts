/**
 * Consumer directory license-class filter.
 * Warranty-only and adjusting-only rows are not insurance-agency discovery.
 * Dual-licensed entities that also hold a genuine AGENCY LICENSE stay published.
 * Direct /providers/[slug] and stored regulatory data are untouched.
 */
import { lookupClassification } from '@/lib/national/classification/registry';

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

const AGENCY_LICENSE_TYPE = 'AGENCY LICENSE';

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

function csLicenseType(type: string): string {
  const payload = JSON.stringify({ licenses: [{ type }] });
  return `license_info.cs."${payload.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * PostgREST filter applied before pagination so counts/pages stay accurate.
 * Null license_info is retained. Public Adjuster specialty keeps adjusting firms.
 */
export function applyConsumerDiscoveryLicenseFilter<
  T extends { or: (filters: string) => T },
>(query: T, opts?: { allowAdjusting?: boolean }): T {
  const excluded: string[] = [...DISCOVERY_WARRANTY_LICENSE_TYPES];
  if (!opts?.allowAdjusting) {
    excluded.push(...DISCOVERY_ADJUSTING_LICENSE_TYPES);
  }
  const notExcluded = excluded.map((t) => `not.${csLicenseType(t)}`).join(',');
  return query.or(
    `license_info.is.null,${csLicenseType(AGENCY_LICENSE_TYPE)},and(${notExcluded})`
  );
}
