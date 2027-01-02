/**
 * INS-THUNDERSTORM-001A — one eligibility policy for profiles, discovery,
 * counts, pagination, exact identity search, and sitemap eligibility.
 *
 * License class comes only from jurisdiction plus source license tokens.
 * providers.categories, specialties, and legal-name words are not evidence.
 * This module does not merge records that share an NPN.
 */

import { classMapRole } from './discovery-class-map';

/**
 * neutral: a Mississippi or Vermont producer record. It stays published and on
 * its own state's lists. It is never counted as an agency and never in a sitemap.
 */
export type DiscoveryClass = 'agency' | 'title' | 'neutral' | 'excluded' | 'held';

export type DiscoveryResidency = 'resident' | 'non_resident' | null;

export interface DiscoveryInput {
  jurisdiction?: string | null;
  licenseTypes?: Array<string | null | undefined> | null;
  qualifications?: Array<string | null | undefined> | null;
  residency?: DiscoveryResidency;
  /** Accepted and ignored. Never license-class evidence. */
  categories?: readonly string[] | null;
  name?: string | null;
  licenseNumbers?: Array<string | null | undefined> | null;
}

export interface DiscoveryDecision {
  discoveryClass: DiscoveryClass;
  /** General agency lists, counts, and pages. Title is a separate category. */
  generalAgencyDiscovery: boolean;
  /** Held and excluded records stay reachable by exact name or license number. */
  exactSearchEligible: boolean;
  /** Excluded and held are noindex. Title and neutral stay published and indexable. */
  indexable: boolean;
  /** Agency only. The live sitemap still adds no provider URLs. */
  sitemapEligible: boolean;
  robots: 'index, follow' | 'noindex, follow';
  /** InsuranceAgency JSON-LD is only for a general agency. */
  schemaType: 'InsuranceAgency' | null;
  profileLabel: string;
  /** Source tokens, original spelling, semicolon-split. Not a generic Agency label. */
  presentedClassifications: string[];
  /** This policy never invents health, life, or Medicare specialties. */
  inferredSpecialties: readonly [];
  jurisdiction: string | null;
}

export interface DiscoveryPage<T> {
  total: number;
  page: T[];
  pageIndex: number;
  pageSize: number;
}

/** Canonical spellings stored by current importers. SQL containment is case-sensitive. */
export const EXPRESSIBLE_GENERAL_AGENCY_TYPES = [
  'AGENCY LICENSE',
  'General Lines Agency',
  'Life Agency',
  'Pers Lines Prop and Cas Agency',
  'County Mutual Agency',
  'Resident Producer Firm',
  'Major Lines',
] as const;

export const NV_NONRESIDENT_PRODUCER_FIRM_TYPE = 'Non-Resident Producer Firm';

/** Stored as their own license type before a non-resident firm can match in SQL. */
export const NV_CORE_QUALIFICATION_TYPES = [
  'Casualty',
  'Property',
  'Property and Casualty',
  'Property & Casualty',
  'Life',
  'Accident & Health',
  'Accident and Health',
  'Personal Lines',
  'Variable Life',
] as const;

const JURISDICTION_ALIASES: Record<string, string> = {
  FL: 'FL',
  FLORIDA: 'FL',
  TX: 'TX',
  TEXAS: 'TX',
  NV: 'NV',
  NEVADA: 'NV',
  OH: 'OH',
  OHIO: 'OH',
  MS: 'MS',
  MISSISSIPPI: 'MS',
  VT: 'VT',
  VERMONT: 'VT',
};

export function normalizeClassToken(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, ' ').trim().toUpperCase();
}

/** Split source license text on semicolons only. Identifiers and hyphens stay intact. */
export function splitClassTokens(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(';')
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export function foldIdentity(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, ' ').trim().toUpperCase();
}

/** Case and separator fold. Leading zeros stay. */
export function compactIdentifier(raw: string): string {
  return foldIdentity(raw).replace(/[^A-Z0-9]/g, '');
}

export function sameIdentifier(left: string, right: string): boolean {
  const foldedLeft = foldIdentity(left);
  const foldedRight = foldIdentity(right);
  if (!foldedLeft || !foldedRight) return false;
  if (foldedLeft === foldedRight) return true;
  const compactLeft = compactIdentifier(left);
  const compactRight = compactIdentifier(right);
  return Boolean(compactLeft) && compactLeft === compactRight;
}

export function looksLikeExactLicense(query: string): boolean {
  const trimmed = query.trim();
  if (trimmed.length < 3 || trimmed.length > 40) return false;
  if (/[%_]/.test(trimmed)) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length > 3) return false;
  if (words.filter((word) => /[A-Za-z]{4,}/.test(word)).length >= 2) return false;
  const compact = compactIdentifier(trimmed);
  if (compact.length < 3 || compact.length > 24) return false;
  return /\d/.test(compact);
}

function canonicalJurisdiction(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const key = normalizeClassToken(raw).replace(/[^A-Z]/g, '');
  return JURISDICTION_ALIASES[key] ?? null;
}

function collectPresented(values: Array<string | null | undefined> | null | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values ?? []) {
    for (const token of splitClassTokens(value)) {
      const key = normalizeClassToken(token);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(token);
    }
  }
  return out;
}

/** Any agency type wins, then title. One unmapped or missing type is held, never excluded. */
function classifyTypes(jurisdiction: string, tokens: string[]): DiscoveryClass {
  const roles = tokens.map((token) => classMapRole(jurisdiction, 'type', normalizeClassToken(token)));
  if (roles.includes('agency')) return 'agency';
  if (roles.includes('title')) return 'title';
  if (roles.length === 0 || roles.includes(null)) return 'held';
  return 'excluded';
}

function classifyNevada(
  tokens: string[],
  qualifications: string[],
  residency: DiscoveryResidency
): DiscoveryClass {
  const types: string[] = [];
  const lines = qualifications.map(normalizeClassToken);
  for (const token of tokens.map(normalizeClassToken)) {
    // A profile keeps its lines beside the firm type in licenses[].type.
    if (classMapRole('NV', 'line', token) === 'core') lines.push(token);
    else if (token === 'PRODUCER FIRM' && residency) {
      types.push(residency === 'resident' ? 'RESIDENT PRODUCER FIRM' : 'NON-RESIDENT PRODUCER FIRM');
    } else types.push(token);
  }
  const roles = types.map((token) => classMapRole('NV', 'type', token));
  if (roles.includes('agency')) return 'agency';
  if (roles.includes('agency_if_core')) {
    return lines.some((line) => classMapRole('NV', 'line', line) === 'core') ? 'agency' : 'held';
  }
  return classifyTypes('NV', types);
}

function classifyTokens(input: DiscoveryInput, jurisdiction: string | null, tokens: string[]): DiscoveryClass {
  if (!jurisdiction) return 'held';
  // Mississippi and Vermont producer classes are neutral records, not agencies.
  if (jurisdiction === 'MS' || jurisdiction === 'VT') return 'neutral';
  if (jurisdiction === 'NV') {
    return classifyNevada(
      collectPresented(input.licenseTypes),
      collectPresented(input.qualifications),
      input.residency ?? null
    );
  }
  return classifyTypes(jurisdiction, tokens);
}

export function decisionForClass(
  discoveryClass: DiscoveryClass,
  presented: string[],
  jurisdiction: string | null
): DiscoveryDecision {
  const indexable =
    discoveryClass === 'agency' || discoveryClass === 'title' || discoveryClass === 'neutral';
  const profileLabel =
    discoveryClass === 'agency'
      ? 'Insurance agency'
      : discoveryClass === 'title'
        ? 'Title insurance'
        : 'License on record';
  return {
    discoveryClass,
    generalAgencyDiscovery: discoveryClass === 'agency',
    exactSearchEligible: true,
    indexable,
    sitemapEligible: discoveryClass === 'agency',
    robots: indexable ? 'index, follow' : 'noindex, follow',
    schemaType: discoveryClass === 'agency' ? 'InsuranceAgency' : null,
    profileLabel,
    presentedClassifications: presented,
    inferredSpecialties: [],
    jurisdiction,
  };
}

export function decideDiscovery(input: DiscoveryInput): DiscoveryDecision {
  const jurisdiction = canonicalJurisdiction(input.jurisdiction);
  const presented = collectPresented([...(input.licenseTypes ?? []), ...(input.qualifications ?? [])]);
  const discoveryClass = classifyTokens(input, jurisdiction, presented);
  return decisionForClass(discoveryClass, presented, jurisdiction);
}

export function decideFromProvider(provider: {
  state?: string | null;
  license_state?: string | null;
  license_number?: string | null;
  residency?: DiscoveryResidency;
  licenses?: Array<{
    state?: string | null;
    type?: string | null;
    license_number?: string | null;
  }> | null;
  insurance_types?: readonly string[] | null;
  specialties?: readonly string[] | null;
}): DiscoveryDecision {
  const licenses = provider.licenses ?? [];
  const jurisdiction =
    licenses.find((license) => license.state)?.state ||
    provider.license_state ||
    provider.state ||
    null;
  return decideDiscovery({
    jurisdiction,
    licenseTypes: licenses.map((license) => license.type),
    residency: provider.residency ?? null,
    licenseNumbers: [
      ...licenses.map((license) => license.license_number),
      provider.license_number,
    ],
    // insurance_types is providers.categories. It is intentionally unused.
    categories: provider.insurance_types ?? null,
  });
}

/**
 * Profile robots, JSON-LD, and labels from the stored class.
 * undefined: the class source was not read (not installed, rolled back, or a
 *   failed read). Keep the pre-read-model behaviour and never noindex from
 *   license_info, because Florida rows can store a line of authority there.
 * null: the class source was read and has no row for this provider. Held.
 */
export function decideProfileDiscovery(
  provider: Parameters<typeof decideFromProvider>[0] & {
    discovery_class?: DiscoveryClass | null;
  }
): DiscoveryDecision {
  const fromTokens = decideFromProvider(provider);
  if (provider.discovery_class === undefined) {
    return {
      ...fromTokens,
      indexable: true,
      sitemapEligible: false,
      robots: 'index, follow',
      schemaType: 'InsuranceAgency',
    };
  }
  return decisionForClass(
    provider.discovery_class ?? 'held',
    fromTokens.presentedClassifications,
    fromTokens.jurisdiction
  );
}

export interface ExactIdentityRecord {
  name?: string | null;
  licenseNumbers?: Array<string | null | undefined> | null;
}

export function matchesExactIdentity(record: ExactIdentityRecord, query: string): boolean {
  const wanted = query.trim();
  if (!wanted) return false;
  if (record.name && foldIdentity(record.name) === foldIdentity(wanted)) return true;
  for (const licenseNumber of record.licenseNumbers ?? []) {
    if (licenseNumber && sameIdentifier(licenseNumber, wanted)) return true;
  }
  return false;
}

export function licenseNumbersFromProvider(provider: {
  license_number?: string | null;
  licenses?: Array<{ license_number?: string | null }> | null;
}): string[] {
  const numbers = [
    ...(provider.licenses ?? []).map((license) => license.license_number),
    provider.license_number,
  ];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const number of numbers) {
    if (!number || !number.trim()) continue;
    const key = compactIdentifier(number);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(number.trim());
  }
  return out;
}

/**
 * Filter the eligible set, then count, then slice.
 * Callers must not drop rows after a database range.
 */
export function planDiscoveryPage<T>(
  records: readonly T[],
  decide: (record: T) => DiscoveryDecision,
  pageIndex: number,
  pageSize: number
): DiscoveryPage<T> {
  const eligible = records.filter((record) => decide(record).generalAgencyDiscovery);
  const size = Math.max(1, pageSize);
  const index = Math.max(0, pageIndex);
  const start = index * size;
  return {
    total: eligible.length,
    page: eligible.slice(start, start + size),
    pageIndex: index,
    pageSize: size,
  };
}

export function nationalInsurersMayFillAsk(input: {
  state?: string | null;
  city?: string | null;
}): boolean {
  if (input.state?.trim() || input.city?.trim()) return false;
  return true;
}

const HEALTH_QUALIFICATIONS = new Set([
  'HEALTH',
  'ACCIDENT & HEALTH',
  'ACCIDENT AND HEALTH',
  'ACCIDENT & HEALTH OR SICKNESS',
  'ACCIDENT AND HEALTH OR SICKNESS',
]);

function explicitHealth(qualifications: readonly string[]): boolean {
  return qualifications.some((token) => HEALTH_QUALIFICATIONS.has(normalizeClassToken(token)));
}

function explicitLife(qualifications: readonly string[]): boolean {
  return qualifications.some((token) => {
    const norm = normalizeClassToken(token);
    return norm === 'LIFE' || norm === 'VARIABLE LIFE';
  });
}

export function discoverySafeSpecialties(
  decision: DiscoveryDecision,
  specialties: readonly string[],
  explicitQualifications: readonly string[] = []
): string[] {
  return specialties.filter((specialty) => {
    if (/medicare/i.test(specialty)) return false;
    if (/health/i.test(specialty)) return explicitHealth(explicitQualifications);
    if (/^life$/i.test(specialty)) return explicitLife(explicitQualifications);
    if (/^(agency|independent agency)$/i.test(specialty)) return decision.discoveryClass === 'agency';
    return true;
  });
}

export function discoverySafeCategories(
  decision: DiscoveryDecision,
  categories: readonly string[],
  explicitQualifications: readonly string[] = []
): string[] {
  if (decision.discoveryClass === 'held' || decision.discoveryClass === 'excluded') return [];
  if (decision.discoveryClass === 'title') {
    return categories.filter((category) => /title/i.test(category));
  }
  return categories.filter((category) => {
    if (/medicare/i.test(category)) return false;
    if (category === 'health') return explicitHealth(explicitQualifications);
    if (category === 'life') return explicitLife(explicitQualifications);
    return true;
  });
}

