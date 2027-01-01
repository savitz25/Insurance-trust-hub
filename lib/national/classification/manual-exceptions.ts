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
 * holds. Their jurisdictions are not known in this candidate. They are
 * outside the four-state held census of 9. Do not invent a state, a license
 * number, or a source row for them. Hold only memberships already present.
 */

import type { ClassificationEvidence, DiscoveryClass } from './discovery-policy';

export const OPERO_MENLO_PROVIDER_ID = 'c5f1e44f-8f30-4104-a49b-7ca721ad75ad';
export const BBS_INSURANCE_PROVIDER_ID = 'f6aaca46-793c-416c-a23e-bfd6a38213c9';
export const FIRST_WIN_INSURANCE_PROVIDER_ID = '83e94abe-2ce1-42b6-8455-ac88806ed514';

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
