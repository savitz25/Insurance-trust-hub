/**
 * Refresh one provider-jurisdiction membership after a promotion, a renewal,
 * a verified-state change, or an authoritative license-status change.
 * A missing source, an explicit unverified provider, or an authoritative
 * inactive license retires the stored non-manual row. Manual exceptions are
 * not overwritten. This module does not change profile robots by itself.
 * Florida `unknown`, blank, and `active` are not treated as expired.
 */
import {
  DISCOVERY_POLICY_VERSION,
  decideDiscovery,
  exactLicenseKey,
  type DiscoveryClass,
  type DiscoveryResidency,
} from './discovery-policy';

export const BACKFILL_BATCH_SIZE = 2000;
export const BACKFILL_START_CURSOR = '00000000-0000-0000-0000-000000000000';

export interface BackfillCursorState {
  lastProviderId: string;
  rowsWritten: number;
  completed: boolean;
}

/**
 * Same forward scan the SQL batch uses: ids strictly greater than the stored
 * cursor, ordered, at most one batch. An empty batch completes the cursor.
 * A completed cursor stays completed. Canonical UUID text order matches the
 * uuid comparison used by the SQL cursor.
 */
export function advanceBackfillCursor(
  state: BackfillCursorState,
  orderedProviderIds: readonly string[],
  batchSize = BACKFILL_BATCH_SIZE
): { state: BackfillCursorState; writtenIds: string[] } {
  if (state.completed) return { state, writtenIds: [] };
  const writtenIds: string[] = [];
  for (const id of orderedProviderIds) {
    if (id <= state.lastProviderId) continue;
    writtenIds.push(id);
    if (writtenIds.length >= batchSize) break;
  }
  if (writtenIds.length === 0) {
    return { state: { ...state, completed: true }, writtenIds: [] };
  }
  return {
    state: {
      lastProviderId: writtenIds[writtenIds.length - 1]!,
      rowsWritten: state.rowsWritten + writtenIds.length,
      completed: false,
    },
    writtenIds,
  };
}

export interface RefreshSource {
  jurisdiction: string;
  licenseTypes?: Array<string | null | undefined> | null;
  qualifications?: Array<string | null | undefined> | null;
  residency?: DiscoveryResidency;
  firmLicenseType?: string | null;
  licenseNumbers?: Array<string | null | undefined> | null;
  sourceTable: string;
  sourceRecordId: string;
  /** Undefined is not unverified. Only an explicit false retires the row. */
  verified?: boolean;
  /** Authoritative status text. Dates are not expiration evidence. */
  licenseStatus?: string | null;
}

export interface StoredDiscoveryMembership {
  jurisdiction: string;
  discoveryClass: DiscoveryClass;
  policyVersion: string;
  sourceTable: string;
  sourceRecordId: string;
  licenseNumbers: readonly string[];
  classificationEvidence: 'class' | 'loa_only' | 'absent';
}

export type MembershipRefreshPlan =
  | { action: 'keep'; reason: 'manual_exception' | 'unchanged' }
  | {
      action: 'retire';
      reason: 'source_unavailable' | 'unverified' | 'authoritative_inactive';
    }
  | { action: 'upsert'; membership: StoredDiscoveryMembership };

const AUTHORITATIVE_INACTIVE = /inactive|expired|revoked|suspended|lapsed/i;

/** True only for an explicit inactive, expired, revoked, suspended, or lapsed status. */
export function authoritativeLicenseInactive(status: string | null | undefined): boolean {
  if (!status || !status.trim()) return false;
  return AUTHORITATIVE_INACTIVE.test(status);
}

/** Every stored number, exact key only. No fixed slot and no punctuation strip. */
export function foldStoredLicenseNumbers(
  numbers: Array<string | null | undefined> | null | undefined
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const number of numbers ?? []) {
    if (!number || !number.trim()) continue;
    const key = exactLicenseKey(number);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

export function planMembershipRefresh(
  existing: StoredDiscoveryMembership | null,
  source: RefreshSource | null
): MembershipRefreshPlan {
  if (existing?.sourceTable === 'manual_exception') {
    return { action: 'keep', reason: 'manual_exception' };
  }
  if (!source) return { action: 'retire', reason: 'source_unavailable' };
  if (source.verified === false) return { action: 'retire', reason: 'unverified' };
  if (authoritativeLicenseInactive(source.licenseStatus)) {
    return { action: 'retire', reason: 'authoritative_inactive' };
  }
  const licenseTypes = [...(source.licenseTypes ?? [])];
  const hasLicenseType = licenseTypes.some((token) => Boolean(token && String(token).trim()));
  if (!hasLicenseType && source.firmLicenseType) licenseTypes.push(source.firmLicenseType);
  const decision = decideDiscovery({
    jurisdiction: source.jurisdiction,
    licenseTypes,
    qualifications: source.qualifications,
    residency: source.residency ?? null,
  });
  const licenseNumbers = foldStoredLicenseNumbers(source.licenseNumbers);
  const membership: StoredDiscoveryMembership = {
    jurisdiction: decision.jurisdiction ?? source.jurisdiction.trim().toUpperCase(),
    discoveryClass: decision.discoveryClass,
    policyVersion: DISCOVERY_POLICY_VERSION,
    sourceTable: source.sourceTable,
    sourceRecordId: source.sourceRecordId,
    licenseNumbers,
    classificationEvidence: decision.classificationEvidence,
  };
  if (
    existing &&
    existing.discoveryClass === membership.discoveryClass &&
    existing.policyVersion === membership.policyVersion &&
    existing.sourceTable === membership.sourceTable &&
    existing.sourceRecordId === membership.sourceRecordId &&
    existing.classificationEvidence === membership.classificationEvidence &&
    existing.licenseNumbers.join('\n') === membership.licenseNumbers.join('\n')
  ) {
    return { action: 'keep', reason: 'unchanged' };
  }
  return { action: 'upsert', membership };
}
