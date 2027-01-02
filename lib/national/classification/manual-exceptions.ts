/**
 * Approved manual membership exceptions for INS-THUNDERSTORM-001A-R4.
 * Closed set. This is not a general bypass and it does not name-match.
 *
 * Opero / Menlo provider c5f1e44f-8f30-4104-a49b-7ca721ad75ad:
 * approved Texas agency classification and Vermont neutral producer
 * membership. The exception does not classify California, Idaho, or any
 * other jurisdiction. The Menlo test fixture uses a different id and is
 * not this record.
 *
 * BBS Insurance Inc f6aaca46-793c-416c-a23e-bfd6a38213c9 and
 * 1ST WIN INSURANCE, LLC 83e94abe-2ce1-42b6-8455-ac88806ed514 are explicit
 * holds outside the six-state census. Data Pipeline resolved BBS to Missouri
 * only, license 8407824, agent, and 1ST WIN to Washington only, license
 * 1241805, Insurance Producer. Those facts are recorded below. This module
 * does not invent a membership, a promotion, or a source row for them.
 * Hold only memberships already present inside FL, TX, NV, OH, MS, and VT.
 * An empty list stays empty. Missouri and Washington are not added to the
 * membership check and do not block the six-state status row.
 */

import type { ClassificationEvidence, DiscoveryClass } from './discovery-policy';

export const OPERO_MENLO_PROVIDER_ID = 'c5f1e44f-8f30-4104-a49b-7ca721ad75ad';
export const BBS_INSURANCE_PROVIDER_ID = 'f6aaca46-793c-416c-a23e-bfd6a38213c9';
export const FIRST_WIN_INSURANCE_PROVIDER_ID = '83e94abe-2ce1-42b6-8455-ac88806ed514';

/** Data Pipeline fact. Not a membership jurisdiction and not a source row. */
export const BBS_APPROVED_OUT_OF_SCOPE = {
  jurisdiction: 'MO',
  licenseNumber: '8407824',
  role: 'agent',
} as const;

/** Data Pipeline fact. Not a membership jurisdiction and not a source row. */
export const FIRST_WIN_APPROVED_OUT_OF_SCOPE = {
  jurisdiction: 'WA',
  licenseNumber: '1241805',
  role: 'Insurance Producer',
} as const;

/** Synthetic Menlo page fixture. Not the approved Opero exception. */
export const MENLO_TEST_PROVIDER_ID = 'c5f1e44f-0000-4000-8000-000000000006';

export const APPROVED_MANUAL_PROVIDER_IDS = [
  OPERO_MENLO_PROVIDER_ID,
  BBS_INSURANCE_PROVIDER_ID,
  FIRST_WIN_INSURANCE_PROVIDER_ID,
] as const;

const MANUAL_SOURCE_TABLE = 'manual_exception';

export interface ManualDiscoveryMembership {
  jurisdiction: string;
  discoveryClass: DiscoveryClass;
  classificationEvidence: ClassificationEvidence;
  sourceTable: string;
  sourceRecordId: string;
}

export function isApprovedManualProvider(providerId: string): boolean {
  return (APPROVED_MANUAL_PROVIDER_IDS as readonly string[]).includes(providerId);
}

/** Hold that does not invent a jurisdiction row when no in-scope membership exists. */
export function isProviderGrainHold(providerId: string): boolean {
  return (
    providerId === BBS_INSURANCE_PROVIDER_ID ||
    providerId === FIRST_WIN_INSURANCE_PROVIDER_ID
  );
}

function withManual(
  jurisdiction: string,
  discoveryClass: DiscoveryClass,
  providerId: string,
  existing: ManualDiscoveryMembership | undefined
): ManualDiscoveryMembership {
  return {
    jurisdiction,
    discoveryClass,
    classificationEvidence: 'class',
    sourceTable: MANUAL_SOURCE_TABLE,
    sourceRecordId: existing?.sourceRecordId || providerId,
  };
}

export function applyApprovedManualMemberships(
  providerId: string,
  memberships: readonly ManualDiscoveryMembership[]
): ManualDiscoveryMembership[] {
  if (providerId === OPERO_MENLO_PROVIDER_ID) {
    const byJurisdiction = new Map(memberships.map((row) => [row.jurisdiction, row]));
    byJurisdiction.set(
      'TX',
      withManual('TX', 'agency', providerId, byJurisdiction.get('TX'))
    );
    byJurisdiction.set(
      'VT',
      withManual('VT', 'producer', providerId, byJurisdiction.get('VT'))
    );
    return [...byJurisdiction.values()];
  }
  if (providerId === BBS_INSURANCE_PROVIDER_ID || providerId === FIRST_WIN_INSURANCE_PROVIDER_ID) {
    return memberships.map((row) => withManual(row.jurisdiction, 'held', providerId, row));
  }
  return memberships.map((row) => ({ ...row }));
}
