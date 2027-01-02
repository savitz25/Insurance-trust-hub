/**
 * INS-THUNDERSTORM-001A-R4 robots gate.
 * Merging application code must not change profile robots.
 * The new determination runs only when this flag is the exact value
 * `authorized`, after projection backfill, population verification, and
 * indexing-impact acceptance. No production activation is authorized here.
 * This module reads the server environment only. It does not load credentials.
 */

import { DISCOVERY_POLICY_VERSION, type DiscoveryClass } from './discovery-policy';

export const DISCOVERY_PROJECTION_FLAG = 'INS_THUNDERSTORM_001A_DISCOVERY_PROJECTION';

export const APPROVED_MEMBERSHIP_JURISDICTIONS = ['FL', 'TX', 'NV', 'OH', 'MS', 'VT'] as const;

export type DiscoveryProjectionStatus =
  | 'absent'
  | 'ready'
  | 'inactive'
  | 'stale'
  | 'partial'
  | 'failed';

export interface DiscoveryProjection {
  status: DiscoveryProjectionStatus;
  /** Meaningful only when status is ready. Absent and inactive preserve existing robots. */
  indexable: boolean;
}

export interface DiscoveryMembershipClass {
  discoveryClass: DiscoveryClass;
}

export function discoveryProjectionActive(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env[DISCOVERY_PROJECTION_FLAG] === 'authorized';
}

/**
 * Second term of profile `noIndex`. False unless the flag is on, the
 * projection read succeeded, and every membership is held or excluded.
 * Missing, empty, inactive, or failed reads preserve `noIndex: !verified`.
 */
export function discoveryRobotsNoIndex(
  active: boolean,
  projection: DiscoveryProjection | null | undefined
): boolean {
  if (active !== true) return false;
  if (!projection || projection.status !== 'ready') return false;
  return projection.indexable === false;
}

/**
 * Empty membership means the projection was not written for this provider.
 * One agency, title, producer, or unresolved membership keeps the profile
 * index-eligible. A neutral or excluded membership does not override that.
 */
export function membershipKeepsProfileIndexable(
  memberships: readonly DiscoveryMembershipClass[] | null | undefined
): boolean {
  if (!memberships || memberships.length === 0) return true;
  return memberships.some(
    (membership) =>
      membership.discoveryClass === 'agency' ||
      membership.discoveryClass === 'title' ||
      membership.discoveryClass === 'producer' ||
      membership.discoveryClass === 'unresolved'
  );
}

export function projectionFromMemberships(
  memberships: readonly DiscoveryMembershipClass[] | null | undefined
): DiscoveryProjection {
  if (!memberships || memberships.length === 0) {
    return { status: 'absent', indexable: true };
  }
  return {
    status: 'ready',
    indexable: membershipKeepsProfileIndexable(memberships),
  };
}

export interface MembershipAssessmentRow extends DiscoveryMembershipClass {
  jurisdiction?: string | null;
  policyVersion?: string | null;
}

/**
 * A partial, stale, or failed read is not ready. Callers must not noindex
 * and must not switch the directory onto the membership projection.
 * Omitted policy versions are current so existing complete fixtures stay ready.
 * A present version that is not the active policy is stale.
 */
export function assessMembershipProjection(input: {
  memberships: readonly MembershipAssessmentRow[] | null | undefined;
  readError?: boolean;
  expectedJurisdictions?: readonly string[] | null;
  policyVersion?: string;
}): DiscoveryProjection {
  if (input.readError) return { status: 'failed', indexable: true };
  if (!input.memberships || input.memberships.length === 0) {
    return { status: 'absent', indexable: true };
  }
  const expectedVersion = input.policyVersion ?? DISCOVERY_POLICY_VERSION;
  const stale = input.memberships.some(
    (row) => row.policyVersion != null && row.policyVersion !== expectedVersion
  );
  if (stale) return { status: 'stale', indexable: true };
  const approved = new Set<string>(APPROVED_MEMBERSHIP_JURISDICTIONS);
  const expected = (input.expectedJurisdictions ?? [])
    .map((jurisdiction) => jurisdiction.trim().toUpperCase())
    .filter((jurisdiction) => approved.has(jurisdiction));
  const present = new Set(
    input.memberships.map((row) => (row.jurisdiction ?? '').trim().toUpperCase())
  );
  if (expected.some((jurisdiction) => !present.has(jurisdiction))) {
    return { status: 'partial', indexable: true };
  }
  return {
    status: 'ready',
    indexable: membershipKeepsProfileIndexable(input.memberships),
  };
}

/** Directory, hubs, counts, navigation, and Ask share this switch. */
export function directoryUsesMembershipProjection(input: {
  flagAuthorized: boolean;
  projectionReady: boolean;
  exactIdentity: boolean;
}): boolean {
  return input.flagAuthorized && input.projectionReady && !input.exactIdentity;
}
