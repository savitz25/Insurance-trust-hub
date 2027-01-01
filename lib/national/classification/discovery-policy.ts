/**
 * INS-THUNDERSTORM-001A — one eligibility policy for profiles, discovery,
 * counts, pagination, exact identity search, and sitemap eligibility.
 *
 * License class comes only from jurisdiction plus source license tokens.
 * providers.categories, specialties, and legal-name words are not evidence.
 * This module does not merge records that share an NPN.
 *
 * INS-THUNDERSTORM-001A-R3: Texas title eligibility is Title Agency only.
 * Nevada title eligibility is Resident Title Agency and Non-Resident Title
 * Agency only. A Florida person-grain TYCL is not a failed business class.
 * Public Florida license text is not the classification source.
 * Mississippi and Vermont producer records stay indexable and are not held.
 */

import { classifyFlDfsTycl } from '../fl-dfs-tycl';

/**
 * B5 state-browse caches must append discoveryPolicyCacheSegment().
 * This is not CLASSIFICATION_REGISTRY_VERSION.
 */
export const DISCOVERY_POLICY_VERSION = 'ins-thunderstorm-001a-r3.3';

export function discoveryPolicyCacheSegment(): string {
  return `discovery-policy:${DISCOVERY_POLICY_VERSION}`;
}

export type DiscoveryClass = 'agency' | 'title' | 'excluded' | 'held' | 'unresolved' | 'producer';

/** class: a business-class token was read. loa_only / absent: do not noindex. */
export type ClassificationEvidence = 'class' | 'loa_only' | 'absent';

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
  /**
   * Positive held and excluded classes are noindex.
   * Unresolved and preserved producer records keep index eligibility.
   * Title may stay indexable as its own category.
   */
  indexable: boolean;
  /** Excluded, held, unresolved, and producer rows stay out of sitemaps. The live sitemap still adds no provider URLs. */
  sitemapEligible: boolean;
  robots: 'index, follow' | 'noindex, follow';
  /** InsuranceAgency is only a resolved general agency. Unresolved uses WebPage. */
  schemaType: 'InsuranceAgency' | 'WebPage' | null;
  profileLabel: string;
  /** Source tokens, original spelling, semicolon-split. Not a generic Agency label. */
  presentedClassifications: string[];
  /** This policy never invents health, life, or Medicare specialties. */
  inferredSpecialties: readonly [];
  jurisdiction: string | null;
  classificationEvidence: ClassificationEvidence;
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

const FL_AGENCY = new Set(['AGENCY LICENSE']);
const FL_TITLE = new Set(['TITLE INS AGENCY - CORP OR FIRM', 'NONRESIDENT TITLE AGENCY', 'NON-RESIDENT TITLE AGENCY']);
const FL_EXCLUDED = new Set([
  'SERVICE WARRANTY',
  'AUTOMOBILE WARRANTY',
  'HOME WARRANTY',
  'PUBLIC ADJUSTING FIRM',
  'INDEPENDENT ADJUSTING FIRM',
]);

const TX_AGENCY = new Set([
  'GENERAL LINES AGENCY',
  'LIFE AGENCY',
  'PERS LINES PROP AND CAS AGENCY',
  'COUNTY MUTUAL AGENCY',
]);
const TX_TITLE = new Set(['TITLE AGENCY']);
/** Known TDI class. Not title eligibility until a separate approval. */
const TX_UNAPPROVED_TITLE = new Set(['TITLE DIRECT OPERATIONS']);
const TX_EXCLUDED = new Set([
  'SURPLUS LINES AGENCY',
  'MANAGING GENERAL AGENCY',
  'SPECIALTY INSURANCE AGENCY',
  'REINSURANCE BROKER',
  'REINSURANCE MANAGER',
  'RISK MANAGER AGENCY',
  'LIFE STLMT BROKER',
  'LIFE STLMT PROVIDER',
  'LIFE STLMT LE ESTIMATOR',
  'LIMITED LINES AGENCY',
  'PRE-NEED AGENCY',
  'ADJUSTER',
  'PUBLIC INSURANCE ADJUSTER',
  'LI AGY NOT EXCEEDING $25,000',
]);

const OH_TITLE = new Set(['TITLE', 'TITLE INSURANCE', 'TITLE INSURANCE MARKETING REP']);
const OH_EXCLUDED = new Set([
  'LIMITED LINES',
  'LIMITED LINES PORTABLE ELECTRONICS',
  'LIMITED LINES SELF-SERVICE STORAGE',
  'MANAGING GENERAL AGENT',
  'SURPLUS LINES',
  'SURETY BAIL BOND',
  'NAVIGATOR',
]);

const NV_TITLE = new Set(['RESIDENT TITLE AGENCY', 'NON-RESIDENT TITLE AGENCY']);
/** Known Nevada class. Not title eligibility until a separate approval. */
const NV_UNAPPROVED_TITLE = new Set(['NON-RESIDENT TITLE PLANT']);
const NV_EXCLUDED = new Set([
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
]);
const NV_CORE = new Set<string>([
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
]);
const NV_LIMITED = new Set([
  'LIMITED LINES',
  'CREDIT',
  'TRAVEL',
  'CAR RENTAL',
  'PORTABLE ELECTRONICS',
  'BAGGAGE',
  'SELF-SERVICE STORAGE',
  'PET',
]);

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

type TokenRole = 'agency' | 'title' | 'excluded' | 'ignored' | 'unknown';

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

/** Case and separator fold. Leading zeros stay. Punctuation is removed. Not the exact-match key. */
export function compactIdentifier(raw: string): string {
  return foldIdentity(raw).replace(/[^A-Z0-9]/g, '');
}

/**
 * Exact license key: case-fold, remove whitespace, keep punctuation and leading zeros.
 * `L 125571` matches `L125571`. `L-125571` does not. `000123` does not match `123`.
 */
export function exactLicenseKey(raw: string): string {
  return foldIdentity(raw).replace(/\s+/g, '');
}

export function sameIdentifier(left: string, right: string): boolean {
  const exactLeft = exactLicenseKey(left);
  const exactRight = exactLicenseKey(right);
  return Boolean(exactLeft) && exactLeft === exactRight;
}

/** True when punctuation-stripped forms match and the preserving keys differ. Does not select an entity. */
export function licenseNormalizationCollides(left: string, right: string): boolean {
  const exactLeft = exactLicenseKey(left);
  const exactRight = exactLicenseKey(right);
  if (!exactLeft || !exactRight || exactLeft === exactRight) return false;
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

function roleForToken(jurisdiction: string, token: string): TokenRole {
  const norm = normalizeClassToken(token);
  if (!norm) return 'unknown';
  if (jurisdiction === 'FL') {
    if (FL_AGENCY.has(norm)) return 'agency';
    if (FL_TITLE.has(norm)) return 'title';
    if (FL_EXCLUDED.has(norm) || (norm.includes('WARRANTY') && !norm.includes('TITLE'))) return 'excluded';
    if (norm.includes('ADJUSTING FIRM')) return 'excluded';
    return 'unknown';
  }
  if (jurisdiction === 'TX') {
    if (TX_AGENCY.has(norm)) return 'agency';
    if (TX_TITLE.has(norm)) return 'title';
    if (TX_UNAPPROVED_TITLE.has(norm)) return 'unknown';
    if (TX_EXCLUDED.has(norm)) return 'excluded';
    if (norm.includes('SURPLUS') || norm.includes('REINSURANCE') || norm === 'MANAGING GENERAL AGENCY') {
      return 'excluded';
    }
    return 'unknown';
  }
  if (jurisdiction === 'OH') {
    if (norm === 'MAJOR LINES') return 'agency';
    if (OH_TITLE.has(norm)) return 'title';
    if (norm === 'AGENCY') return 'ignored';
    if (OH_EXCLUDED.has(norm) || norm.startsWith('LIMITED LINES')) return 'excluded';
    return 'unknown';
  }
  if (jurisdiction === 'MS') {
    if (norm.includes('ADJUSTER')) return 'excluded';
    return 'unknown';
  }
  if (jurisdiction === 'VT') {
    if (norm.includes('ADJUSTER')) return 'excluded';
    return 'unknown';
  }
  return 'unknown';
}

function reduceRoles(roles: TokenRole[]): DiscoveryClass {
  if (roles.includes('agency')) return 'agency';
  if (roles.includes('title')) return 'title';
  if (roles.length === 0 || roles.includes('unknown') || roles.includes('ignored')) return 'held';
  return 'excluded';
}

function isNvCoreQualification(token: string): boolean {
  return NV_CORE.has(normalizeClassToken(token));
}

/** The first stored Nevada qualification repeats the firm license type. It is not a product line. */
function nevadaLicenseTokens(licenseTypes: string[], qualifications: string[]): string[] {
  const tokens = licenseTypes.map((token) => token.trim()).filter(Boolean);
  if (tokens.length > 0) return tokens;
  const first = qualifications.map((token) => token.trim()).filter(Boolean)[0];
  return first ? [first] : [];
}

function nevadaProductQualifications(licenseTypes: string[], qualifications: string[]): string[] {
  const stored = qualifications.map((token) => token.trim()).filter(Boolean);
  const licenseNorms = new Set(
    nevadaLicenseTokens(licenseTypes, qualifications).map((token) => normalizeClassToken(token))
  );
  const explicitTypes = licenseTypes.map((token) => token.trim()).filter(Boolean);
  const body = explicitTypes.length === 0 ? stored.slice(1) : stored;
  return body.filter((token) => !licenseNorms.has(normalizeClassToken(token)));
}

function isNvLimitedQualification(token: string): boolean {
  const norm = normalizeClassToken(token);
  return NV_LIMITED.has(norm) || norm.startsWith('LIMITED LINES');
}

function classifyNevada(
  licenseTypes: string[],
  qualifications: string[],
  residency: DiscoveryResidency
): DiscoveryClass {
  const norms = nevadaLicenseTokens(licenseTypes, qualifications).map(normalizeClassToken).filter(Boolean);
  const producer = norms.filter((token) => token.includes('PRODUCER FIRM'));
  const residentFirm =
    producer.some((token) => token === 'RESIDENT PRODUCER FIRM' || token.startsWith('RESIDENT ')) ||
    (residency === 'resident' &&
      producer.some((token) => !token.includes('NON-RESIDENT') && !token.includes('NONRESIDENT')));
  const nonResidentFirm =
    producer.some((token) => token.includes('NON-RESIDENT') || token.includes('NONRESIDENT')) ||
    (residency === 'non_resident' && producer.length > 0 && !residentFirm);

  if (residentFirm) return 'agency';

  if (nonResidentFirm) {
    const productQualifications = nevadaProductQualifications(licenseTypes, qualifications);
    if (productQualifications.some(isNvCoreQualification)) return 'agency';
    if (productQualifications.some(isNvLimitedQualification)) return 'excluded';
    return 'held';
  }

  if (norms.some((token) => NV_TITLE.has(token))) return 'title';
  if (norms.some((token) => NV_UNAPPROVED_TITLE.has(token))) return 'held';
  if (
    norms.some(
      (token) =>
        NV_EXCLUDED.has(token) ||
        token.includes('SURPLUS') ||
        token.includes('MANAGING GENERAL') ||
        token.includes('REINSURANCE') ||
        token.includes('ADJUSTER')
    )
  ) {
    return 'excluded';
  }
  if (norms.some((token) => isNvLimitedQualification(token))) return 'excluded';
  return 'held';
}

function classifyTokens(input: DiscoveryInput, jurisdiction: string | null, tokens: string[]): DiscoveryClass {
  if (!jurisdiction) return 'held';
  if (jurisdiction === 'NV') {
    return classifyNevada(
      collectPresented(input.licenseTypes),
      collectPresented(input.qualifications),
      input.residency ?? null
    );
  }
  if (jurisdiction === 'MS' || jurisdiction === 'VT') {
    const roles = tokens.map((token) => roleForToken(jurisdiction, token));
    if (roles.includes('excluded')) return 'excluded';
    if (roles.length === 0) return 'held';
    return 'producer';
  }
  return reduceRoles(tokens.map((token) => roleForToken(jurisdiction, token)));
}

/**
 * Florida individual TYCL text (Health, Life, and the other person-grain
 * producer classes) is not a business license class. Agency TYCL such as
 * AGENCY LICENSE stays class evidence. Unmapped text stays class evidence
 * and follows the held rule.
 */
function isFlattenedFloridaAuthority(token: string): boolean {
  if (roleForToken('FL', token) !== 'unknown') return false;
  const tycl = classifyFlDfsTycl(token);
  return (
    tycl.confidence !== 'REVIEW_REQUIRED' &&
    tycl.grain === 'person' &&
    (tycl.namespace === 'producer' || tycl.namespace === 'limited_lines')
  );
}

function classificationEvidenceFor(
  jurisdiction: string | null,
  presented: string[]
): ClassificationEvidence {
  if (presented.length === 0) return 'absent';
  const structural = presented.filter((token) => {
    if (jurisdiction !== 'FL') return true;
    return !isFlattenedFloridaAuthority(token);
  });
  if (structural.length === 0) return 'loa_only';
  return 'class';
}

function decisionFor(
  discoveryClass: DiscoveryClass,
  presented: string[],
  jurisdiction: string | null,
  evidence: ClassificationEvidence
): DiscoveryDecision {
  const indexable =
    discoveryClass === 'agency' ||
    discoveryClass === 'title' ||
    discoveryClass === 'unresolved' ||
    discoveryClass === 'producer';
  const profileLabel =
    discoveryClass === 'agency'
      ? 'Insurance agency'
      : discoveryClass === 'title'
        ? 'Title insurance'
        : discoveryClass === 'producer'
          ? 'Producer license on record'
          : discoveryClass === 'unresolved'
            ? 'Insurance listing'
            : 'License on record';
  const schemaType =
    discoveryClass === 'agency' ? 'InsuranceAgency' : discoveryClass === 'unresolved' ? 'WebPage' : null;
  return {
    discoveryClass,
    generalAgencyDiscovery: discoveryClass === 'agency',
    exactSearchEligible: true,
    indexable,
    sitemapEligible: evidence === 'class' && (discoveryClass === 'agency' || discoveryClass === 'title'),
    robots: indexable ? 'index, follow' : 'noindex, follow',
    schemaType,
    profileLabel,
    presentedClassifications: presented,
    inferredSpecialties: [],
    jurisdiction,
    classificationEvidence: evidence,
  };
}

export function decideDiscovery(input: DiscoveryInput): DiscoveryDecision {
  const jurisdiction = canonicalJurisdiction(input.jurisdiction);
  const presented = collectPresented([...(input.licenseTypes ?? []), ...(input.qualifications ?? [])]);
  const evidence = classificationEvidenceFor(jurisdiction, presented);
  let discoveryClass = classifyTokens(input, jurisdiction, presented);
  if (evidence !== 'class') discoveryClass = 'unresolved';
  const shown =
    evidence === 'class'
      ? presented.filter((token) => jurisdiction !== 'FL' || !isFlattenedFloridaAuthority(token))
      : [];
  return decisionFor(discoveryClass, shown, jurisdiction, evidence);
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
  // Public Florida license text is a flattened copy. It is not the DFS class.
  if (canonicalJurisdiction(jurisdiction) === 'FL') {
    const hasStoredType = licenses.some((license) => Boolean(license.type?.trim()));
    return decisionFor('unresolved', [], 'FL', hasStoredType ? 'loa_only' : 'absent');
  }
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
    const key = exactLicenseKey(number);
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
  if (
    decision.discoveryClass === 'held' ||
    decision.discoveryClass === 'excluded' ||
    decision.discoveryClass === 'unresolved' ||
    decision.discoveryClass === 'producer'
  ) {
    return [];
  }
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

