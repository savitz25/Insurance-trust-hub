/**
 * INS-THUNDERSTORM-001A license type -> discovery class.
 *
 * One row per known source token, whole-token match after normalizeClassToken.
 * A token that is not listed here is HELD. There is no prefix or substring rule.
 * supabase/drafts/ins-001a-discovery-class-forward-NOT-APPLIED.sql seeds
 * discovery_private.license_class_map with the same rows, and
 * scripts/check-ins-001a-read-model.ts fails when the two lists differ.
 *
 * kind 'type' is the license type. kind 'line' is a Nevada line of authority.
 * role 'agency_if_core' is an agency only when a 'core' line is also recorded.
 */
export type ClassMapState = 'FL' | 'TX' | 'OH' | 'NV';
export type ClassMapKind = 'type' | 'line';
export type ClassMapRole = 'agency' | 'agency_if_core' | 'title' | 'excluded' | 'core';
export type ClassMapRow = readonly [ClassMapState, ClassMapKind, string, ClassMapRole];

function rows(
  state: ClassMapState,
  kind: ClassMapKind,
  role: ClassMapRole,
  tokens: readonly string[]
): ClassMapRow[] {
  return tokens.map((token) => [state, kind, token, role] as const);
}

export const DISCOVERY_CLASS_MAP: readonly ClassMapRow[] = [
  ...rows('FL', 'type', 'agency', ['AGENCY LICENSE']),
  ...rows('FL', 'type', 'title', [
    'TITLE INS AGENCY - CORP OR FIRM',
    'NONRESIDENT TITLE AGENCY',
    'NON-RESIDENT TITLE AGENCY',
  ]),
  ...rows('FL', 'type', 'excluded', [
    'SERVICE WARRANTY',
    'AUTOMOBILE WARRANTY',
    'HOME WARRANTY',
    'PUBLIC ADJUSTING FIRM',
    'INDEPENDENT ADJUSTING FIRM',
    'MANAGING GENERAL AGENT',
    'REINSURANCE INTERMEDIARY BROKER',
    'REINSURANCE INTERMEDIARY MANAGER',
    'BAIL BOND AGENCY LICENSE',
    'PORTABLE ELECTRONICS OR EYEWEAR - AGENT',
    'NON-RES PORTABLE ELECTRONICS OR EYEWEAR - AGENT',
    'PORTABLE ELECTRONICS OR EYEWEAR LEAD - AGENT',
    'NON-RES PORTABLE ELECTRONICS OR EYEWEAR LEAD-AGENT',
    'IN-TRANSIT & STORAGE PERS PROP',
    'CREDIT',
    'NONRESIDENT CREDIT INSURANCE AGENT',
    'RESIDENT TRAVEL INSURANCE',
    'NON-RESIDENT TRAVEL INSURANCE',
    'RESIDENT MOTOR VEHICLE RENTAL',
    'NON RESIDENT MOTOR VEHICLE RENTAL',
  ]),

  ...rows('TX', 'type', 'agency', [
    'GENERAL LINES AGENCY',
    'LIFE AGENCY',
    'PERS LINES PROP AND CAS AGENCY',
    'COUNTY MUTUAL AGENCY',
  ]),
  ...rows('TX', 'type', 'title', ['TITLE AGENCY', 'TITLE DIRECT OPERATIONS']),
  ...rows('TX', 'type', 'excluded', [
    'SURPLUS LINES AGENCY',
    'MANAGING GENERAL AGENCY',
    'SPECIALTY INSURANCE AGENCY',
    'REINSURANCE BROKER',
    'REINSURANCE MANAGER',
    'RISK MANAGER AGENCY',
    'LIFE STLMNT BROKER',
    'LIFE STLMNT PROVIDER',
    'LIFE STLMNT LE ESTIMATOR',
    'LIMITED LINES AGENCY',
    'PRE-NEED AGENCY',
    'ADJUSTER',
    'PUBLIC INSURANCE ADJUSTER',
    'LI AGY NOT EXCEEDING $25,000',
    'DISCOUNT HTHCARE PRGM OPER REG',
  ]),

  ...rows('OH', 'type', 'agency', ['MAJOR LINES']),
  ...rows('OH', 'type', 'title', ['TITLE', 'TITLE INSURANCE', 'TITLE INSURANCE MARKETING REP']),
  ...rows('OH', 'type', 'excluded', [
    'LIMITED LINES',
    'LIMITED LINES PORTABLE ELECTRONICS',
    'LIMITED LINES SELF-SERVICE STORAGE',
    'MANAGING GENERAL AGENT',
    'SURPLUS LINES',
    'SURETY BAIL BOND',
    'NAVIGATOR',
  ]),

  ...rows('NV', 'type', 'agency', ['RESIDENT PRODUCER FIRM']),
  ...rows('NV', 'type', 'agency_if_core', ['NON-RESIDENT PRODUCER FIRM']),
  ...rows('NV', 'type', 'title', [
    'RESIDENT TITLE AGENCY',
    'NON-RESIDENT TITLE AGENCY',
    'NON-RESIDENT TITLE PLANT',
  ]),
  ...rows('NV', 'type', 'excluded', [
    'RESIDENT SURPLUS LINES BROKER',
    'NON-RESIDENT SURPLUS LINES BROKER',
    'RESIDENT MANAGING GENERAL AGENCY',
    'NON-RESIDENT MANAGING GENERAL AGENCY',
    'RESIDENT INSURANCE CONSULTANT',
    'NON-RESIDENT REINSURANCE INTERMEDIARY BROKER',
    'RESIDENT REINSURANCE INTERMEDIARY BROKER',
    'NON-RESIDENT REINSURANCE INTERMEDIARY MANAGER',
    'RESIDENT REINSURANCE INTERMEDIARY MANAGER',
    'NON-RESIDENT PROVIDER OF VIATICAL SETTLEMENTS',
    'RESIDENT PROVIDER OF VIATICAL SETTLEMENTS',
    'NON-RESIDENT BROKER OF VIATICAL SETTLEMENTS',
    'INDEPENDENT ADJUSTER',
    'PUBLIC ADJUSTER',
  ]),
  ...rows('NV', 'line', 'core', [
    'CASUALTY',
    'PROPERTY',
    'PROPERTY AND CASUALTY',
    'PROPERTY & CASUALTY',
    'LIFE',
    'ACCIDENT & HEALTH',
    'ACCIDENT AND HEALTH',
    'ACCIDENT & HEALTH OR SICKNESS',
    'ACCIDENT AND HEALTH OR SICKNESS',
    'PERSONAL LINES',
    'VARIABLE LIFE',
  ]),
];

const ROLE_BY_KEY = new Map<string, ClassMapRole>(
  DISCOVERY_CLASS_MAP.map(([state, kind, token, role]) => [`${state}|${kind}|${token}`, role])
);

/** Expects a token already folded by normalizeClassToken. */
export function classMapRole(
  state: string,
  kind: ClassMapKind,
  normalizedToken: string
): ClassMapRole | null {
  return ROLE_BY_KEY.get(`${state}|${kind}|${normalizedToken}`) ?? null;
}
