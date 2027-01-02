import { searchLegalInsurers } from '@/lib/national/legal-insurer-search';
import { AsyncLocalStorage } from 'node:async_hooks';
import { insuranceAskHref, planInsuranceRequest, readInsuranceRequest } from './request';
import { NAME_CANDIDATE_WINDOW, collectInsuranceNameCandidates, nameCandidateWindow, revalidateSelection, type AgencySourceRow, type NameCandidate, type NameCandidateStream, type NameCandidateWindow, type NameSource } from './name-candidates';
import {
  ACTIVE_CREDENTIALS_PER_ENTITY,
  BRIDGES_PER_ENTITY,
  OTHER_CREDENTIALS_PER_ENTITY,
  PUBLIC_CONTACTS_PER_ENTITY,
  UNKNOWN_CREDENTIALS_PER_ENTITY,
  isCertifiedExactNpnBridge,
  projectCertifiedAgency,
  selectDisplayCredentials,
  type BridgeRow,
  type ContactRow,
  type CredentialRow,
  type ProviderSlugRow,
} from './agency-card-projection';
import { invalidResearch } from './research-intent';
import { recoveryFor } from './recovery';
import {
  applyUnresolvedProduct,
  rememberProductOnInterpretation,
  unresolvedProductsBlockingCensus,
} from './product-intent';
import { distinctiveNameTokens, escapeNamePattern } from './name-match';
import type { InsuranceRequestOptions, RecoveryAction } from './contract';
import { createClient } from '@supabase/supabase-js';
import {
  ASK_DEFINITIONS,
  CREDENTIAL_STATES,
  INSURANCE_ASK_CONTRACT,
  INSURANCE_ASK_PAGE_SIZE,
  LOCKED_CENSUS,
} from './contract';
import { askCacheKey, cacheGetCount, cacheSetCount } from './cache';
import type { ParsedInsuranceAsk, InsuranceResearchQuery } from './contract';
import {
  getSupabaseServiceRoleKey,
  getSupabaseUrl,
  isSupabaseAdminConfigured,
} from '@/lib/supabase/config';
import { PUBLIC_PERSON_PROFILES_ENABLED } from '@/lib/national/publication';
import { getPublishedByNaic, insurerProfilePath, listPublishedInsurers, searchPublishedInsurers, type PublishedInsurer } from '@/lib/national/legal-insurer-pilot';
import { AGENCY_MULTISTATE } from '@/lib/national/home-intel';
import { loaSourceDatasetsForJurisdiction } from '@/lib/national/loa';
import { nationalInsurersMayFillAsk } from '@/lib/national/classification/discovery-policy';

export type AskCard = {
  entityId: string;
  entityClass: 'person' | 'agency' | 'insurer';
  displayName: string;
  npn: string | null;
  naicCode: string | null;
  credentialJurisdiction: string | null;
  credentialStatus: string | null;
  licenseNumber: string | null;
  licenseClass: string | null;
  loas: string[];
  sourceDataset: string | null;
  sourceObservedAt: string | null;
  href: string | null;
  publicationNote: string | null;
  whyMatched: string;
  /** Recorded public address. Present only for a certified exact-NPN agency bridge. */
  recordedPlace?: string | null;
  publicPhone?: string | null;
  publicEmail?: string | null;
  /** State-specific credential lines. Set only when that bridge exists. */
  credentialFacts?: string[];
  evidenceFamily?: string;
  planYear?: string | null;
  matchEvidence?: { method: string; field: string; value: string; requested: string; entityId: string; entityClass: string; source: string; normalization: string[] };
  selectionHref?: string;
};

export type AskCountRow = { label: string; value: number; grain: string };

export type InsuranceAskResult = {
  terminalState?: string;
  candidateSelection?: boolean;
  candidateTruncated?: boolean;
  /** TH-SEARCH-R1-019F: present only for organization-name candidate results. */
  nameCandidateWindow?: NameCandidateWindow;
  recoveryActions?: RecoveryAction[];
  contract: typeof INSURANCE_ASK_CONTRACT;
  queryText: string;
  parsed: ParsedInsuranceAsk;
  resultType: string;
  entityClass: string | null;
  results: AskCard[];
  counts: AskCountRow[];
  pagination: { page: number; pageSize: number; total: number; hasMore: boolean };
  provenance: {
    sourceFamily: string;
    geographyMeaning: string;
    officialAsOf: string;
    grain: string;
    exclusions: string[];
  };
  limitations: string[];
  elapsedMs: number;
  coverageState: 'KNOWN' | 'UNKNOWN' | 'PARTIAL' | 'NOT_ACQUIRED' | 'REQUEST_ONLY' | 'UNSUPPORTED';
};

const LIMITATIONS = [
  'Person, agency, and legal insurer stay separate classes.',
  'Credential jurisdiction is not office location or service territory.',
  'Line of authority is not carrier appointment.',
  'Marketplace evidence is not a state license and not certification.',
  'Missing evidence is not a clean record.',
  'Public people pages = 0. Public graph-agency profiles = 0.',
];

export type AdminDb = {
  from: (table: string) => {
    select: (columns: string, opts?: { count?: 'exact'; head?: boolean }) => Chain;
  };
};

type Chain = {
  select: (columns: string, opts?: { count?: 'exact'; head?: boolean }) => Chain;
  eq: (col: string, val: string | boolean) => Chain;
  neq: (col: string, val: string) => Chain;
  ilike: (col: string, val: string) => Chain;
  in: (col: string, val: string[]) => Chain;
  not: (col: string, op: string, val: unknown) => Chain;
  order: (col: string, opts?: { ascending?: boolean; nullsFirst?: boolean }) => Chain;
  range: (from: number, to: number) => Chain;
  limit: (n: number) => PromiseLike<QueryResult> & Chain;
  then: Promise<QueryResult>['then'];
};

type QueryResult = { data: unknown[] | null; count: number | null; error: { message: string } | null };

const sourceContext = new AsyncLocalStorage<{db:AdminDb; insurers?:PublishedInsurer[]}>();
/** Fixture-only dependency scope; never accepted from a public request. */
export function withInsuranceSource<T>(source: AdminDb, task: () => Promise<T>, insurers?:PublishedInsurer[]): Promise<T> { return sourceContext.run({db:source,insurers}, task); }
function checkedSource(source: AdminDb): AdminDb {
  function guard(chain: Chain): Chain { return new Proxy(chain, { get(target, key) {
    if (key === "then") return (yes: (r: QueryResult) => unknown, no: (e: unknown) => unknown) => Promise.resolve(target).then(r => { if (r.error || r.data === null && r.count === null) throw new Error("Insurance research source unavailable"); return r; }).then(yes, no);
    const value = Reflect.get(target, key);
    return typeof value === "function" ? (...args: unknown[]) => guard(value.apply(target, args)) : value;
  } }); }
  return { from: table => ({ select: (columns, opts) => guard(source.from(table).select(columns, opts)) }) };
}
function db(): AdminDb {
  const fixture = sourceContext.getStore();
  if (fixture) return checkedSource(fixture.db);
  const url = getSupabaseUrl();
  const key = getSupabaseServiceRoleKey();
  if (!url || !key) {
    throw new Error('Supabase admin client requires SUPABASE_SERVICE_ROLE_KEY (server-only).');
  }
  return checkedSource(createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.any([AbortSignal.timeout(15000), ...(init?.signal ? [init.signal] : [])]) }) },
  }) as unknown as AdminDb);
}

type EntityRow = {
  id: string;
  entity_kind: string;
  npn: string | null;
  display_name: string;
  legal_name: string;
  identity_kind?: string;
  identity_confidence?: string;
  license_credentials?: CredEmbed[] | CredEmbed | null;
  loa_observations?: Array<{ official_text: string; source_dataset?: string; source_observed_at?: string | null }> | null;
};

type CredEmbed = {
  id: string;
  jurisdiction: string;
  regulatory_status: string;
  license_number: string;
  license_class: string | null;
  source_dataset: string;
  source_observed_at: string | null;
  entity_kind?: string;
  loa_observations?: Array<{ official_text: string; source_dataset?: string; source_observed_at?: string | null }>;
};

function asArray<T>(value: T | T[] | null | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function whyAgency(row: EntityRow, cred: CredEmbed | undefined, loas: string[]): string {
  const bits = [
    'it is classified as an agency',
    row.npn ? `its organization NPN is ${row.npn}` : 'it is a canonical agency identity in the graph',
    cred
      ? `it is linked to a ${cred.jurisdiction} credential (credential jurisdiction, not service territory)`
      : 'it is linked to indexed credential evidence',
  ];
  if (loas.length) {
    bits.push(
      cred?.jurisdiction === 'FL'
        ? `the indexed Florida DFS credential-class text includes ${loas.join(' and ')} (not an official national LOA codebook, and not an appointment)`
        : `indexed official LOA text includes ${loas.join(' and ')} (not an appointment)`,
    );
  }
  return `This agency matches because ${bits.join(', ')}.`;
}

export async function executeInsuranceAsk(raw: string, page = 1, pageSize = INSURANCE_ASK_PAGE_SIZE, options: InsuranceRequestOptions = {}): Promise<InsuranceAskResult> {
  if(!Number.isInteger(pageSize)||pageSize<1||pageSize>50)return {...emptyBase(invalidResearch(raw,'Page size must be an integer from 1 to 50.'),Date.now()),terminalState:'INVALID_INPUT'};
  const result = await executeInsurancePlan(planInsuranceRequest(raw, page, options), pageSize);
  await attachVerifiedProviderHrefs(result);
  const q = result.parsed.query;
  result.recoveryActions = recoveryFor(q);
  if(q.identifier && new Set(result.results.map(r=>r.entityId)).size>1 && !q.selectedEntity){result.candidateSelection=true;result.terminalState='NEEDS_CLARIFICATION';for(const row of result.results)row.selectionHref=insuranceAskHref({q:raw,options:q.requestOptions,selected:row.entityId});}
  result.terminalState ??= q.terminalState ?? (q.mode === 'fail_closed' ? q.refinement ? 'NEEDS_CLARIFICATION' : 'CAPABILITY_LIMITATION' : q.mode === 'directory' ? 'DIRECTORY_HANDOFF' : q.mode === 'definition' ? 'EXPLANATION' : result.results.length || result.counts.length ? 'RESULTS' : 'NO_MATCH');
  if (result.terminalState === 'NEEDS_CLARIFICATION' && result.coverageState === 'UNSUPPORTED' && !q.coverageState) {
    result.coverageState = 'PARTIAL';
  }
  if (q.mode === 'directory') { result.provenance.sourceFamily = 'Separate public directory'; result.provenance.grain = 'Directory handoff; no regulatory identities retrieved'; result.provenance.geographyMeaning = `Selected ZIP ${q.directoryZip}; recorded directory address, not service territory`; }
  // TH-DISCOVERY-PARITY-001B: a requested consumer product (homeowners/auto/flood/...) is never an
  // official LOA in this extract (see product-intent.ts). Rather than hide the result set (the old
  // SQA-009 behavior), interpret.ts/product-intent.ts now let real rows execute and this appends one
  // explicit, un-missable disclosure to WHATEVER result came back so the product is never silently
  // dropped and never silently satisfied.
  if (q.requestedProduct?.length && q.mode !== 'fail_closed') {
    const products = q.requestedProduct.join(', ');
    result.limitations = [
      `Requested product (${products}) is a consumer term, not an official agency/insurer line of authority in this extract -- these results are NOT asserted to be ${products}-specific.`,
      ...result.limitations,
    ];
  }
  return result;
}
async function executeInsurancePlan(parsed: ParsedInsuranceAsk, pageSize: number): Promise<InsuranceAskResult> {
  const started = Date.now();
  parsed.query.pageSize = Math.max(1, Math.min(50, Math.floor(pageSize)));
  const q = parsed.query;
  const blockedProducts = unresolvedProductsBlockingCensus(parsed.raw, q);
  if (blockedProducts.length) {
    applyUnresolvedProduct(q, blockedProducts);
    rememberProductOnInterpretation(parsed, blockedProducts);
  }
  const empty = emptyBase(parsed, started);

  if (q.mode === 'fail_closed' || q.mode === 'definition') {
    empty.elapsedMs = Date.now() - started;
    return empty;
  }

  if (q.mode === 'directory') {
    return executeDirectoryMode(parsed, q, started);
  }

  if (!sourceContext.getStore() && !isSupabaseAdminConfigured()) {
    throw new Error("Insurance research source unavailable");
  }

  if (q.nameQuery) return lookupNameCandidates(parsed, started);

  if (q.mode === 'identifier' && q.identifier?.type === 'npn') {
    return lookupNpn(parsed, started);
  }

  if (q.mode === 'evidence' && q.identifier?.type === 'npn' && q.evidenceFamily === 'marketplace') {
    return lookupMarketplace(parsed, started);
  }

  if (q.mode === 'evidence' && q.identifier?.type === 'npn' && q.evidenceFamily === 'appointment') {
    return lookupAppointment(parsed, started);
  }

  if (q.mode === 'identifier' && q.identifier?.type === 'naic_company_code') {
    return lookupNaic(parsed, started);
  }

  if (q.entityClass === 'insurer' && q.mode === 'entity') {
    return listInsurers(parsed, started);
  }

  if (q.entityClass === 'person' && q.mode === 'entity' && !q.identifier) {
    return listPersons(parsed, started);
  }

  if (q.mode === 'count' || q.mode === 'aggregate' || q.mode === 'comparison') {
    return counts(parsed, started);
  }

  return listAgencies(parsed, started);
}

/**
 * TH-DISCOVERY-RESET-001: directory mode used to always return an empty handoff shell, hiding the
 * real local-directory capability (getProviders/searchProviders, the same source that backs this
 * hub's own /directory page) behind a bare "no regulatory identities retrieved" placeholder.
 * Delegates directly to that existing query -- not a second matcher -- for a supplied ZIP or a
 * city already resolved to one of this source's existing FL_LAUNCH_COUNTIES ids.
 */
async function executeDirectoryMode(parsed: ParsedInsuranceAsk, q: InsuranceResearchQuery, started: number): Promise<InsuranceAskResult> {
  const empty = emptyBase(parsed, started);
  if (!q.directoryZip && !q.directoryLaunchCountyId) {
    empty.elapsedMs = Date.now() - started;
    return empty;
  }
  try {
    // Dynamic import: lib/providers/queries.ts transitively imports the 'server-only'-guarded
    // Supabase client wrapper, which throws immediately on a top-level static import outside
    // Next's own server runtime -- including plain-tsx CI scripts that import this module (e.g.
    // check-th-search-r1-013.ts) but never reach directory mode. A dynamic import defers module
    // evaluation until this branch actually executes.
    const { getProviders } = await import('@/lib/providers/queries');
    const pageSize = q.pageSize ?? INSURANCE_ASK_PAGE_SIZE;
    const offset = (q.page - 1) * pageSize;
    const { providers, total } = await getProviders(
      q.directoryZip
        ? { zip: q.directoryZip, limit: pageSize, offset }
        : { launchCountyId: q.directoryLaunchCountyId, limit: pageSize, offset },
    );
    const place = q.directoryZip ? `ZIP ${q.directoryZip}` : q.directoryContext?.requestedLocation ?? 'the requested area';
    const results: AskCard[] = providers.map((p) => ({
      entityId: p.id,
      entityClass: 'agency',
      displayName: p.name,
      npn: null,
      naicCode: null,
      credentialJurisdiction: p.license_state ?? p.state ?? null,
      credentialStatus: null,
      licenseNumber: p.license_number ?? null,
      licenseClass: null,
      loas: Array.isArray(p.insurance_types) ? p.insurance_types.map(String) : [],
      sourceDataset: 'ins-directory-providers',
      sourceObservedAt: p.license_checked_at ?? null,
      href: `/providers/${p.slug}`,
      publicationNote: 'PUBLIC_PROFILE',
      whyMatched: `Recorded public-directory address in ${place}. A recorded address is not a confirmed service area -- a directory record does not mean this agency serves every customer in the surrounding area.`,
    }));
    const result = finish(parsed, results, total, started, 'ins-directory-providers');
    result.terminalState = results.length ? 'RESULTS' : 'NO_MATCH';
    result.provenance.sourceFamily = 'InsuranceTrustHub verified public agency directory';
    result.provenance.geographyMeaning = `Recorded public-directory address in ${place}; not service territory`;
    result.limitations = [
      'Recorded public-directory address is not a confirmed service area, appointment territory, or product availability.',
      'This directory is a separate source from the regulatory credential graph and does not confirm licensing, appointments, or lines of authority.',
      ...result.limitations,
    ];
    return result;
  } catch {
    empty.elapsedMs = Date.now() - started;
    empty.coverageState = 'UNSUPPORTED';
    empty.limitations = ['The public-directory research backend is temporarily unavailable.', ...empty.limitations];
    return empty;
  }
}

function unmappedNpnClass(parsed: ParsedInsuranceAsk, rows: EntityRow[], started: number): InsuranceAskResult | undefined {
  const kinds = [...new Set(rows.map(r=>r.entity_kind))];
  if(kinds.every(k=>['person','agency','legal_insurer'].includes(k)))return undefined;
  const reason='The exact NPN matched an indexed source class that this person/agency/legal-insurer contract cannot safely classify. This is a completed lookup limitation, not an invalid NPN or a source outage. Use the official research action to establish the intended class.';
  const effective:ParsedInsuranceAsk={...parsed,query:{...parsed.query,mode:'fail_closed',coverageState:'PARTIAL',failReason:reason},interpretation:[...parsed.interpretation,{label:'Source class requiring clarification',value:kinds.join(', ')}]};
  const result=emptyBase(effective,started);result.terminalState='CAPABILITY_LIMITATION';result.limitations=[reason,...LIMITATIONS];result.provenance.grain='Exact NPN source observation; entity class not projected or joined to evidence';return result;
}

async function lookupNpn(parsed: ParsedInsuranceAsk, started: number): Promise<InsuranceAskResult> {
  const npn = parsed.query.identifier!.value;
  const { data } = await db()
    .from('national_entities')
    .select('id, entity_kind, npn, display_name, legal_name, identity_kind, identity_confidence')
    .eq('npn', npn)
    .limit(20);
  let rows = (data ?? []) as EntityRow[];
  if (parsed.query.selectedEntity) { const selected = rows.find(r => r.id === parsed.query.selectedEntity); if (!selected) throw new Error('Candidate no longer matches the exact identifier'); rows = [selected]; }
  const classLimitation=unmappedNpnClass(parsed,rows,started);if(classLimitation)return classLimitation;
  const results: AskCard[] = [];
  for (const row of rows) {
    const cls = classOf(row.entity_kind);
    const creds = await credentialsForEntity(row.id, 8);
    const cred = creds[0];
    const personBlocked = cls === 'person' && !PUBLIC_PERSON_PROFILES_ENABLED;
    results.push({
      entityId: row.id,
      entityClass: cls,
      displayName: row.display_name || row.legal_name,
      npn: row.npn,
      naicCode: null,
      credentialJurisdiction: cred?.jurisdiction ?? null,
      credentialStatus: cred?.regulatory_status ?? null,
      licenseNumber: cred?.license_number ?? null,
      licenseClass: cred?.license_class ?? null,
      loas: [],
      sourceDataset: cred?.source_dataset ?? null,
      sourceObservedAt: cred?.source_observed_at ?? null,
      href: null,
      publicationNote: personBlocked
        ? 'Research identity — public producer report is not currently published.'
        : cls === 'agency'
          ? 'Research identity — public graph-agency profile is not currently published. Directory listings are a separate ZIP surface.'
          : 'Research identity — public legal-insurer profile only if in the Wave-1 cohort.',
      whyMatched: `This ${cls} matches because its indexed NPN is ${npn}. NPN is an identifier, not an endorsement. Class was not assumed from the digits.`,
    });
  }
  return finish(
    parsed,
    results,
    results.length,
    started,
    rows.length > 1 ? 'Multiple entity classes share this NPN. They are not merged.' : 'Labeled NPN lookup',
  );
}

async function credentialsForEntity(entityId: string, limit: number): Promise<CredEmbed[]> {
  const { data } = await db()
    .from('license_credentials')
    .select('id, jurisdiction, regulatory_status, license_number, license_class, source_dataset, source_observed_at')
    .eq('entity_id', entityId)
    .order('jurisdiction', { ascending: true })
    .limit(limit);
  return (data ?? []) as CredEmbed[];
}

async function lookupMarketplace(parsed: ParsedInsuranceAsk, started: number): Promise<InsuranceAskResult> {
  const npn = parsed.query.identifier!.value;
  const year = parsed.query.marketplacePlanYear;
  const identity = await lookupNpn(parsed, started);
  if(identity.terminalState==='CAPABILITY_LIMITATION')return identity;
  if (identity.results.length !== 1) {
    identity.terminalState = identity.results.length ? 'NEEDS_CLARIFICATION' : 'NO_MATCH';
    identity.limitations = ['Marketplace evidence requires a resolved source identity. NPN digits do not establish producer class.', ...identity.limitations];
    return identity;
  }
  let query = db()
    .from('cms_marketplace_observations')
    .select('id, npn, evidence_type, plan_year, status, source_dataset, source_observed_at, identity_attachment')
    .eq('npn', npn)
    .order('plan_year', { ascending: false })
    .limit(parsed.query.pageSize ?? INSURANCE_ASK_PAGE_SIZE);
  if (year) query = query.eq('plan_year', year);
  const { data } = await query;
  const rows = (data ?? []) as Array<{
    id: string;
    npn: string;
    evidence_type: string;
    plan_year: string | null;
    status: string | null;
    source_dataset: string;
    source_observed_at: string | null;
    identity_attachment: string;
  }>;
  const extra: AskCard[] = rows.map((row) => ({
    entityId: identity.results[0]!.entityId,
    entityClass: identity.results[0]!.entityClass,
    displayName: identity.results[0]!.displayName,
    npn: row.npn,
    naicCode: null,
    credentialJurisdiction: null,
    credentialStatus: null,
    licenseNumber: null,
    licenseClass: null,
    loas: [],
    sourceDataset: row.source_dataset,
    sourceObservedAt: row.source_observed_at,
    href: null,
    publicationNote: 'CMS Marketplace overlay. Not a state DOI license. Not certification.',
    whyMatched: `This row matches because CMS Marketplace evidence is attached to NPN ${npn}${row.plan_year ? ` for plan year ${row.plan_year}` : ''}. Marketplace evidence is not a state license and is not certification.`,
    evidenceFamily: row.evidence_type,
    planYear: row.plan_year,
  }));
  const limitations = [
    ...LIMITATIONS,
    'Marketplace evidence is a federal overlay. It does not prove a state line of authority or a carrier appointment.',
  ];
  const result = finish(
    parsed,
    extra.length ? extra : identity.results,
    extra.length || identity.results.length,
    started,
    year ? `CMS Marketplace overlay, plan year ${year}` : 'CMS Marketplace overlay (all indexed years for this NPN)',
  );
  result.limitations = limitations;
  result.counts = extra.length ? [{ label: 'Indexed Marketplace observations', value: extra.length, grain: 'Federal Marketplace observations for the selected NPN; not distinct providers or state licenses' }] : [];
  result.provenance.sourceFamily = 'cms_marketplace_observations; national_entities for identity';
  if (!extra.length) {
    result.terminalState = 'EVIDENCE_UNAVAILABLE';
    result.coverageState = 'PARTIAL';
    result.limitations = [
      'No CMS Marketplace observation is indexed for this labeled NPN (and plan year, if given). Missing is not a finding that the producer is unregistered.',
      ...limitations,
    ];
  }
  return result;
}

async function lookupAppointment(parsed: ParsedInsuranceAsk, started: number): Promise<InsuranceAskResult> {
  const npn = parsed.query.identifier!.value;
  const named = (parsed.query.appointerName ?? '').trim().toLowerCase();
  const { data: entities } = await db()
    .from('national_entities')
    .select('id, entity_kind, npn, display_name, legal_name')
    .eq('npn', npn)
    .limit(20);
  let rows = (entities ?? []) as EntityRow[];
  if (parsed.query.selectedEntity) rows = rows.filter(r=>r.id === parsed.query.selectedEntity);
  const classLimitation=unmappedNpnClass(parsed,rows,started);if(classLimitation)return classLimitation;
  if(rows.length>1)return {...await lookupNpn(parsed,started),terminalState:'NEEDS_CLARIFICATION',limitations:['Select the source class/identity before attaching appointment evidence.',...LIMITATIONS]};
  if (!rows.length) {
    return finish(parsed, [], 0, started, 'Labeled NPN had no indexed entity for appointment lookup');
  }
  if(!named)return {...await lookupNpn(parsed,started),terminalState:'NEEDS_CLARIFICATION',limitations:['Specify the appointing entity; LOA is not appointment.',...LIMITATIONS]};
  const {data: namedAppointers} = await db().from('national_entities').select('id, entity_kind, npn, display_name, legal_name').eq('entity_kind','carrier').ilike('display_name', `%${escapeNamePattern(named)}%`).order('id').limit(11);
  const targets = (namedAppointers??[]) as EntityRow[];
  if(targets.length===11)return {...await lookupNpn(parsed,started),terminalState:'NEEDS_CLARIFICATION',limitations:['The appointing name is too broad. Enter a more specific source name.',...LIMITATIONS]};
  const targetIds=targets.map(t=>t.id);
  if(!targetIds.length)return {...await lookupNpn(parsed,started),terminalState:'EVIDENCE_UNAVAILABLE',limitations:['No indexed appointing identity matches this name. This is not a finding of unauthorized activity.',...LIMITATIONS]};
  const results: AskCard[] = [];
  for (const row of rows) {
    const { data: rels } = await db()
      .from('national_relationships')
      .select('id, relationship_type, status, source_dataset, source_observed_at, to_entity_id, from_entity_id')
      .eq('from_entity_id', row.id)
      .in('to_entity_id', targetIds)
      .in('relationship_type', ['appointed_by', 'APPOINTED_TO', 'appointed_to', 'APPOINTED_BY'])
      .limit(parsed.query.pageSize ?? INSURANCE_ASK_PAGE_SIZE);
    const relRows = (rels ?? []) as Array<{
      id: string;
      relationship_type: string;
      status: string | null;
      source_dataset: string;
      source_observed_at: string | null;
      to_entity_id: string;
    }>;
    const toIds = relRows.map((r) => r.to_entity_id).filter(Boolean);
    const names = new Map<string, EntityRow>();
    if (toIds.length) {
      const { data: tos } = await db()
        .from('national_entities')
        .select('id, entity_kind, npn, display_name, legal_name')
        .in('id', toIds)
        .limit(parsed.query.pageSize ?? INSURANCE_ASK_PAGE_SIZE);
      for (const t of (tos ?? []) as EntityRow[]) names.set(t.id, t);
    }
    for (const rel of relRows) {
      const appointer = names.get(rel.to_entity_id);
      const label = appointer?.display_name || appointer?.legal_name || rel.to_entity_id;
      if (named && !label.toLowerCase().includes(named.replace(/\?$/, '').slice(0, 48))) continue;
      results.push({
        entityId: row.id,
        entityClass: classOf(row.entity_kind),
        displayName: row.display_name || row.legal_name,
        npn: row.npn,
        naicCode: null,
        credentialJurisdiction: null,
        credentialStatus: null,
        licenseNumber: null,
        licenseClass: null,
        loas: [],
        sourceDataset: rel.source_dataset,
        sourceObservedAt: rel.source_observed_at,
        href: null,
        publicationNote:
          'Indexed appointment relationship. Not employment. Not a legal-insurer identity unless a confirmed APPOINTER_RESOLVES_TO crosswalk exists. County appointment files are not service territory.',
        whyMatched: `This ${classOf(row.entity_kind)} matches because NPN ${npn} is linked to an indexed ${rel.relationship_type} relationship with ${label}. A line of authority does not establish this appointment.`,
        evidenceFamily: 'appointment',
      });
    }
  }
  const result = finish(
    parsed,
    results,
    results.length,
    started,
    'Indexed appointment relationships only (not LOA, not service territory)',
  );
  if (!results.length) {
    result.results = (await lookupNpn(parsed,started)).results;
    result.terminalState='EVIDENCE_UNAVAILABLE';
    result.coverageState='PARTIAL';
    result.limitations = [
      'Indexed appointment evidence does not currently prove this relationship. That is not a finding of “unauthorized,” and a state license or LOA does not fill the gap.',
      ...LIMITATIONS,
    ];
  }
  return result;
}

function insurerCard(published: PublishedInsurer): AskCard {
  return {
          entityId: published.entity_id,
          entityClass: 'insurer',
          displayName: published.canonical_legal_name,
          npn: null,
          naicCode: published.naic_cocode,
          credentialJurisdiction: null,
          credentialStatus: null,
          licenseNumber: null,
          licenseClass: null,
          loas: [],
          sourceDataset: 'ins-insurer-006-wave1',
          sourceObservedAt: published.report_dates[0] ?? null,
          href: insurerProfilePath(published.slug),
          publicationNote: null,
          whyMatched: `This legal insurer matches because the official record lists NAIC company code ${published.naic_cocode}. A consumer brand is not assumed.`,
        };
}

async function lookupNaic(parsed: ParsedInsuranceAsk, started: number): Promise<InsuranceAskResult> {
  const code = parsed.query.identifier!.value.padStart(5, '0');
  const published = publishedByNaic(code) ?? publishedByNaic(parsed.query.identifier!.value);
  const results: AskCard[] = published ? [insurerCard(published)] : [];
  const result = finish(
    parsed,
    results,
    results.length,
    started,
    'NAIC company code (Wave-1 public cohort unless unpublished)',
  );
  if (!results.length) {
    result.limitations = [
      UNPUBLISHED_NAIC,
      ...LIMITATIONS,
    ];
  }
  return result;
}

const UNPUBLISHED_NAIC =
  'InsuranceTrustHub has not published a legal-insurer research profile for this NAIC company code. Graph identity may still exist. Absence of a public page is not a finding about the company.';
/** Page 1 of a broadened insurer query shows at most this many Wave-1 /insurers/ cards. */
const WAVE1_INSURER_PAGE1_CAP = 5;

// TH-DISCOVERY-GEN-001: shared RESULTS-FIRST broadening -- an unsupported mass-cohort request for
// a NON-agency class (legal insurer, individual producer/person) never dead-ends with zero
// providers when a state is resolved. It broadens to real agencies for that state (listAgencies,
// the same function already backing the passing "insurance agencies in Florida" case); if that
// state's agency data is itself unacquired, it falls back once more to the real, always-available
// national Wave-1 legal-insurer cohort. Every row and the top-level limitations explicitly say
// what class the results actually are and that they are broader, not the originally-requested
// class -- never a silent relabel. No state at all (nothing to broaden into) stays fail_closed.
async function broadenUnsupportedClassToAgencies(
  parsed: ParsedInsuranceAsk,
  started: number,
  state: string | undefined,
  reason: string,
  originalClassNoun: string,
  fallbackAlternatives: string[],
  // TH-DISCOVERY-PARITY-001B: true only when the Wave-1 national cohort IS the originally
  // requested class (legal insurer) -- see wave1NationalFallback's doc comment for why this must
  // never be true for the person/agency broadening call sites.
  sameClassAsWave1 = false,
): Promise<InsuranceAskResult> {
  if (state) {
    // INS-UX-NAV-SEARCH-001-FIX-001: mix Wave-1 /insurers/ cards with saveable directory
    // agencies only when the directory actually has published listings. Fixture sources
    // with an empty directory keep the labeled agency-graph broadening path.
    if (sameClassAsWave1) {
      const mixed = await mixPublishedInsurersWithDirectoryAgencies(
        parsed,
        started,
        state,
        reason,
        originalClassNoun,
      );
      if (mixed) return mixed;
    }
    const broaderParsed: ParsedInsuranceAsk = { ...parsed, query: { ...parsed.query, entityClass: 'agency', nameQuery: undefined, mode: 'entity' } };
    const broader = await listAgencies(broaderParsed, started, false);
    if (broader.results.length === 0) {
      // TH-DISCOVERY-PARITY-001B: before falling all the way to the geography-neutral Wave-1
      // cohort, try the separate public verified-agency directory (the same source backing
      // /directory and the ZIP-based directory mode) scoped to the resolved city/state -- a real,
      // geography-aware query against actual provider data, not a static list. This covers states
      // this extract has no regulatory-credential bulk data for (e.g. CA/WA/CO/NJ) but that the
      // public directory does have real listings for.
      const directory = await broadenAgencyToPublicDirectory(parsed, started, state, parsed.query.requestedCity);
      if (directory) {
        directory.limitations = [reason, ...directory.limitations];
        directory.parsed = withLoaMismatchDisclosure(parsed, parsed.query.linesOfAuthority);
        directory.coverageState = 'PARTIAL';
        return directory;
      }
      const national = wave1NationalFallback(parsed, started, reason, originalClassNoun, state, sameClassAsWave1);
      if (national) return national;
      const base = emptyBase(parsed, started);
      return {
        ...base,
        resultType: 'fail_closed',
        parsed: { ...parsed, query: { ...parsed.query, mode: 'fail_closed', failReason: reason, alternatives: fallbackAlternatives } },
        elapsedMs: Date.now() - started,
        coverageState: 'UNSUPPORTED',
      };
    }
    const place = parsed.query.jurisdiction?.meaning === 'credential_jurisdiction' ? `a ${state} credential` : state;
    broader.results = broader.results.map((row) => ({
      ...row,
      whyMatched: `Broader ${state} insurance agency result, not ${originalClassNoun} -- ${state === 'FL' ? 'these are separate regulated classes' : `${place} does not establish a local county office or service area`}. ${row.whyMatched}`,
    }));
    broader.limitations = [
      reason,
      `These are insurance agencies, not ${originalClassNoun} -- the requested cohort is not published as a directory. ${state} credential jurisdiction does not establish office location or service territory.`,
      ...broader.limitations,
    ];
    broader.coverageState = 'PARTIAL';
    // The original request (parsed) is preserved for interpretation/display; only the executed
    // query underneath (agency, same jurisdiction) differs, and that difference is what the
    // limitations above and each row's whyMatched disclose.
    broader.parsed = parsed;
    broader.entityClass = 'agency';
    return broader;
  }
  // TH-DISCOVERY-GEN-001: no geography at all to broaden into locally -- still show the real
  // national Wave-1 legal-insurer cohort rather than a zero-provider dead end (a bare provider
  // category with no geography is still DISCOVERY, not a reason for an empty screen).
  const national = wave1NationalFallback(parsed, started, reason, originalClassNoun, undefined, sameClassAsWave1);
  if (national) return national;
  const base = emptyBase(parsed, started);
  return {
    ...base,
    resultType: 'fail_closed',
    parsed: { ...parsed, query: { ...parsed.query, mode: 'fail_closed', failReason: reason, alternatives: fallbackAlternatives } },
    elapsedMs: Date.now() - started,
    coverageState: 'UNSUPPORTED',
  };
}

/**
 * TH-DISCOVERY-PARITY-001B: shared "real, broader, honestly-disclosed" last-resort fallback to the
 * published Wave-1 legal-insurer national cohort. Used by every class's broadening chain --
 * agency-direct requests in an unsupported jurisdiction (listAgencies), and the person/legal-insurer
 * broadening above -- once neither this extract's regulatory-credential bulk data nor the separate
 * public agency directory has anything for the resolved geography. Never silently relabels the
 * cohort as the originally requested class: every row and the top-level limitations say plainly
 * what class this actually is (a legal insurer) and that it is broader, not local/class-specific.
 *
 * `sameClassAsWave1` must be true only when the ORIGINALLY REQUESTED class already IS legal
 * insurer (listInsurers's own call): the previous version of this fallback always appended a "NOT
 * ${originalClassNoun}" class-mismatch disclosure regardless of caller, which produced a literally
 * false and confusing claim -- "NOT a legal insurer" -- on top of rows that manifestly ARE the
 * published Wave-1 legal-insurer cohort, whenever an insurer-class request (e.g. "home insurance
 * company Trenton NJ") reached this fallback. The geography caveat ("not specific to <state>")
 * still always applies; only the class-mismatch clause is class-conditional.
 */
function wave1NationalFallback(
  parsed: ParsedInsuranceAsk,
  started: number,
  reason: string,
  originalClassNoun: string,
  state: string | undefined,
  sameClassAsWave1: boolean,
): InsuranceAskResult | undefined {
  if (
    !nationalInsurersMayFillAsk({
      state,
      city: parsed.query.requestedCity,
    })
  ) {
    return undefined;
  }
  const nationalRows: AskCard[] = publishedInsurers()
    .map((published): AskCard => ({
      entityId: published.entity_id,
      entityClass: 'insurer',
      displayName: published.canonical_legal_name,
      npn: null,
      naicCode: published.naic_cocode,
      credentialJurisdiction: null,
      credentialStatus: null,
      licenseNumber: null,
      licenseClass: null,
      loas: [],
      sourceDataset: 'ins-insurer-006-wave1',
      sourceObservedAt: published.report_dates[0] ?? null,
      href: insurerProfilePath(published.slug),
      publicationNote: null,
      whyMatched: state
        ? `BROADER NATIONAL RESULT -- not specific to ${state}. This is a published Wave-1 legal-insurer identity, not a local ${state} match${sameClassAsWave1 ? '' : ` and not ${originalClassNoun}`}. The legal name and NAIC code on the profile establish identity; no ${state} presence or office is implied.`
        : `BROADER NATIONAL RESULT${sameClassAsWave1 ? '' : ` -- not ${originalClassNoun}`}. This is a published Wave-1 legal-insurer identity. The legal name and NAIC code on the profile establish identity.`,
    }))
    .slice(0, parsed.query.pageSize ?? INSURANCE_ASK_PAGE_SIZE);
  if (!nationalRows.length) return undefined;
  const national = finish(
    parsed,
    nationalRows,
    nationalRows.length,
    started,
    state
      ? 'Wave-1 published legal-insurer national cohort (broader fallback; no acquired state agency data)'
      : 'Wave-1 published legal-insurer national cohort (broader fallback; no requested geography)',
  );
  national.limitations = [
    reason,
    state
      ? `${state} insurance-agency bulk credentials have not been acquired for this jurisdiction -- this is not zero agencies, it is a research-source gap. These ${nationalRows.length} results are the published national Wave-1 legal-insurer cohort, NOT specific to ${state} or the requested county${sameClassAsWave1 ? '' : ` and NOT ${originalClassNoun}`} -- broader, not local.`
      : `These ${nationalRows.length} results are the published national Wave-1 legal-insurer cohort${sameClassAsWave1 ? '' : `, NOT ${originalClassNoun}`} -- a bounded published sample, not the full requested census.`,
    ...national.limitations,
  ];
  national.coverageState = 'PARTIAL';
  national.parsed = withLoaMismatchDisclosure(parsed, parsed.query.linesOfAuthority);
  return national;
}

async function mixPublishedInsurersWithDirectoryAgencies(
  parsed: ParsedInsuranceAsk,
  started: number,
  state: string,
  reason: string,
  originalClassNoun: string,
): Promise<InsuranceAskResult | undefined> {
  const page = parsed.query.page ?? 1;
  const pageSize = parsed.query.pageSize ?? INSURANCE_ASK_PAGE_SIZE;
  const national = wave1NationalFallback(parsed, started, reason, originalClassNoun, state, true);
  const wave1 = (national?.results ?? []).slice(0, WAVE1_INSURER_PAGE1_CAP);
  if (!wave1.length) return undefined;
  const agenciesOnPage1 = Math.max(0, pageSize - wave1.length);
  const offset = page === 1 ? 0 : agenciesOnPage1 + (page - 2) * pageSize;
  const limit = page === 1 ? agenciesOnPage1 : pageSize;
  const directory = await loadPublishedDirectoryPage(state, parsed.query.requestedCity, limit, offset);
  if (!directory || (page === 1 && !directory.results.length) || (page > 1 && !(directory.total > 0))) {
    return undefined;
  }
  const combined = page === 1 ? [...wave1, ...directory.results] : directory.results;
  const mixedTotal = wave1.length + directory.total;
  const classes = new Set(combined.map((row) => row.entityClass));
  const base = national ?? emptyBase(parsed, started);
  base.results = combined;
  base.entityClass = classes.size === 1 ? (combined[0]?.entityClass ?? null) : null;
  base.counts = [
    {
      label: 'Matching insurers',
      value: wave1.length,
      grain: 'Wave-1 published legal-insurer profiles; not a state authorized-company census',
    },
    {
      label: 'Matching agencies',
      value: directory.total,
      grain: 'Verified public-directory listings; not legal insurers',
    },
  ];
  base.limitations = [
    reason,
    'Published Wave-1 legal-insurer profiles and published public-directory agency listings are mixed on this result. Insurer counts and agency counts stay separate. Directory agencies are not legal insurers.',
    ...base.limitations.filter((item, index, all) => all.indexOf(item) === index),
  ];
  base.parsed = withLoaMismatchDisclosure(parsed, parsed.query.linesOfAuthority);
  base.coverageState = 'PARTIAL';
  base.pagination = {
    page,
    pageSize,
    total: mixedTotal,
    hasMore: page * pageSize < mixedTotal,
  };
  base.provenance = {
    ...base.provenance,
    grain: 'Mixed Wave-1 legal-insurer profiles and verified public-directory agencies',
    sourceFamily: 'Wave-1 published legal insurers and InsuranceTrustHub verified public agency directory',
  };
  return base;
}

async function listInsurers(parsed: ParsedInsuranceAsk, started: number): Promise<InsuranceAskResult> {
  if (parsed.query.nameQuery) {
    const matches = publishedSearch(parsed.query.nameQuery).slice(0, parsed.query.pageSize ?? INSURANCE_ASK_PAGE_SIZE);
    const results: AskCard[] = matches.flatMap((match) => {
      const published = publishedByNaic(match.naicCode ?? '');
      if (!published) return [];
      return [{
      entityId: published.entity_id,
      entityClass: 'insurer',
      displayName: published.canonical_legal_name,
      npn: null,
      naicCode: published.naic_cocode,
      credentialJurisdiction: null,
      credentialStatus: null,
      licenseNumber: null,
      licenseClass: null,
      loas: [],
      sourceDataset: 'ins-insurer-006-wave1',
      sourceObservedAt: published.report_dates[0] ?? null,
      href: insurerProfilePath(published.slug),
      publicationNote: null,
      whyMatched: 'This published legal-insurer identity is a bounded normalized-name candidate. The legal name and NAIC code on the profile establish identity; the consumer brand is not assumed.',
    }];
    });
    return finish(parsed, results, results.length, started, 'Wave-1 published legal-insurer normalized-name candidates');
  }
  const isDomicileQuery = parsed.query.jurisdiction?.meaning === 'regulatory_domicile' || parsed.query.domicile;
  const reason = isDomicileQuery
    ? 'Legal-insurer domicile is not a complete national Ask field in this extract. Wave-1 public profiles (26) store domicile as null; 6,185 graph identities are not a domicile census. Use a labeled NAIC company code.'
    : 'Ask does not list all 6,185 legal insurers as a directory. Use a labeled NAIC company code, or browse the published Wave-1 /insurers cohort.';
  // A genuine "domiciled in X" question is a different, distinct regulatory concept an agency
  // result cannot answer at all, so it deliberately stays UNSUPPORTED rather than broadening into
  // an unrelated class of evidence.
  const state = !isDomicileQuery ? parsed.query.jurisdiction?.state : undefined;
  if (isDomicileQuery) {
    const base = emptyBase(parsed, started);
    return {
      ...base,
      resultType: 'fail_closed',
      parsed: { ...parsed, query: { ...parsed.query, mode: 'fail_closed', failReason: reason, alternatives: ['What is a legal insurer?', 'Find insurer NAIC code 10064.'] } },
      elapsedMs: Date.now() - started,
      coverageState: 'UNSUPPORTED',
    };
  }
  return broadenUnsupportedClassToAgencies(parsed, started, state, reason, 'a legal insurer', ['What is a legal insurer?', 'Find insurer NAIC code 10064.'], true);
}

// TH-DISCOVERY-GEN-001: "insurance agent"/"insurance producer" is a provider-category phrase, not
// a company name -- individual producer profiles cannot be mass-published (a real, confirmed
// publication-safety constraint), but that must never mean zero providers. Broadens to real
// agencies (or the national Wave-1 cohort) the exact same way listInsurers already does for an
// unsupported legal-insurer cohort.
async function listPersons(parsed: ParsedInsuranceAsk, started: number): Promise<InsuranceAskResult> {
  const reason = 'Public individual-producer profile pages are not published. Individual producer cohorts are not publicly published as a directory; use a labeled NPN.';
  const state = parsed.query.jurisdiction?.state;
  return broadenUnsupportedClassToAgencies(parsed, started, state, reason, 'individual producers', ['Find NPN 1234567.']);
}

async function counts(parsed: ParsedInsuranceAsk, started: number): Promise<InsuranceAskResult> {
  const q = parsed.query;
  if (q.mode === 'comparison' && q.jurisdiction && q.compareJurisdiction) {
    const directoryA = await directoryAgencyCount(q.jurisdiction.state);
    const directoryB = directoryA == null ? null : await directoryAgencyCount(q.compareJurisdiction.state);
    if (directoryA != null && directoryB != null) {
      return finish(parsed, [], 0, started, 'same-class published directory comparison', [
        { label: `${q.jurisdiction.state} published insurance agencies`, value: directoryA, grain: DIRECTORY_AGENCY_GRAIN },
        { label: `${q.compareJurisdiction.state} published insurance agencies`, value: directoryB, grain: DIRECTORY_AGENCY_GRAIN },
      ]);
    }
    const a = await countEntities('agency', q.jurisdiction.state);
    const b = await countEntities('agency', q.compareJurisdiction.state);
    return finish(
      parsed,
      [],
      0,
      started,
      'same-class credential comparison',
      [
        { label: `${q.jurisdiction.state} agency identities with attached credentials`, value: a, grain: 'canonical agency' },
        { label: `${q.compareJurisdiction.state} agency identities with attached credentials`, value: b, grain: 'canonical agency' },
      ],
    );
  }
  if (q.aggregateMetric === 'credentials_by_state') {
    const states = ['FL', 'TX', 'MA', 'OH', 'VT'];
    const rows: AskCountRow[] = [];
    for (const st of states) {
      rows.push({
        label: `${st} agency credentials (credential jurisdiction)`,
        value: await countCredentialRows('agency', st),
        grain: 'license_credentials rows',
      });
    }
    return finish(parsed, [], 0, started, 'credentials by credential jurisdiction', rows);
  }
  if (q.aggregateMetric === 'multi_state_agencies') {
    return finish(parsed, [], 0, started, 'multi-state agencies', [
      {
        label: 'Agencies with 2 credentialed states (FL/TX/MA/OH/VT extracts)',
        value: AGENCY_MULTISTATE.two,
        grain: 'canonical agency (locked INS-HOME-003 rollup; NPN identity, not name merge)',
      },
    ]);
  }
  const kind = q.entityClass === 'person' ? 'person' : q.entityClass === 'insurer' ? 'legal_insurer' : 'agency';
  const state = q.jurisdiction?.state;
  if (kind === 'legal_insurer') {
    if (!nationalInsurersMayFillAsk({ state, city: q.requestedCity })) {
      const reason =
        'A location-specific Ask does not use the national legal-insurer census. Unrelated national insurers are not a local count.';
      const base = emptyBase(parsed, started);
      return {
        ...base,
        resultType: 'fail_closed',
        counts: [],
        parsed: { ...parsed, query: { ...parsed.query, mode: 'fail_closed', failReason: reason } },
        limitations: [reason, ...base.limitations],
        elapsedMs: Date.now() - started,
        coverageState: 'UNSUPPORTED',
      };
    }
    const n = await countKind('legal_insurer', LOCKED_CENSUS.legalInsurers);
    return finish(parsed, [], 0, started, 'legal insurer count', [
      { label: 'Legal insurer entities in the graph', value: n, grain: 'canonical legal_insurer (not public pages; not consumer brands)' },
    ]);
  }
  if (kind === 'agency' && state && !q.linesOfAuthority?.length) {
    const listed = await directoryAgencyCount(state);
    if (listed != null) {
      return finish(parsed, [], listed, started, `published ${state} agency directory`, [
        { label: `Published ${state} insurance agencies`, value: listed, grain: DIRECTORY_AGENCY_GRAIN },
      ]);
    }
  }
  const n = await countEntities(kind, state, q.linesOfAuthority);
  return finish(parsed, [], n, started, q.jurisdiction ? `${q.jurisdiction.meaning} = ${state}` : 'national extract', [
    {
      label:
        kind === 'person'
          ? `Person identities with attached ${state ?? ''} credentials`.trim()
          : `Agency identities with attached ${state ?? ''} credentials`.trim(),
      value: n,
      grain: kind === 'person' ? 'canonical person entity' : 'canonical agency entity',
    },
  ]);
}

const DIRECTORY_AGENCY_GRAIN = 'public directory listing classed as an insurance agency from its state license type';

/** Same class source as the directory lists and hub counts. null keeps the credential-graph count. */
async function directoryAgencyCount(state: string): Promise<number | null> {
  if (sourceContext.getStore()) return null;
  try {
    const { countDiscoveryAgencies } = await import('@/lib/dfs/provider-head-count');
    return await countDiscoveryAgencies(state);
  } catch {
    return null;
  }
}

async function countKind(kind: string, fallback: number): Promise<number> {
  const key = askCacheKey(['kind', kind]);
  const cached = cacheGetCount(key);
  if (cached != null) return cached;
  try {
    const { count, error } = await db()
      .from('national_entities')
      .select('id', { count: 'exact', head: true })
      .eq('entity_kind', kind);
    if (error || count == null) return cacheSetCount(key, fallback);
    return cacheSetCount(key, count);
  } catch {
    return cacheSetCount(key, fallback);
  }
}

async function countCredentialRows(kind: string, state: string): Promise<number> {
  const key = askCacheKey(['cred-rows', kind, state]);
  const cached = cacheGetCount(key);
  if (cached != null) return cached;
  const { count } = await db()
    .from('license_credentials')
    .select('id', { count: 'exact', head: true })
    .eq('entity_kind', kind)
    .eq('jurisdiction', state);
  return cacheSetCount(key, count ?? 0);
}

async function countEntities(kind: string, state?: string, loas?: string[]): Promise<number> {
  const key = askCacheKey(['entities', kind, state, (loas ?? []).join('+')]);
  const cached = cacheGetCount(key);
  if (cached != null) return cached;
  const fallback =
    kind === 'agency' && state === 'FL' && !loas?.length
      ? LOCKED_CENSUS.flDistinctAgencies
      : kind === 'person' && state === 'FL' && !loas?.length
        ? LOCKED_CENSUS.flDistinctPersons
        : kind === 'agency' && !state
          ? LOCKED_CENSUS.agencies
          : kind === 'person' && !state
            ? LOCKED_CENSUS.persons
            : 0;
  try {
    let query = db()
      .from('national_entities')
      .select('id, license_credentials!inner(id)', { count: 'exact', head: true })
      .eq('entity_kind', kind);
    if (state) query = query.eq('license_credentials.jurisdiction', state);
    if (loas?.length) {
      for (const loa of loas) query = query.ilike('license_credentials.license_class', `%${loa}%`);
    }
    const { count, error } = await query;
    if (error || count == null) return cacheSetCount(key, fallback);
    return cacheSetCount(key, count);
  } catch {
    return cacheSetCount(key, fallback);
  }
}

async function listAgencies(
  parsed: ParsedInsuranceAsk,
  started: number,
  // TH-DISCOVERY-PARITY-001B: false only for the internal "broaderParsed" sub-call from
  // broadenUnsupportedClassToAgencies below. That caller already applies its OWN directory-then-
  // Wave1 fallback tier once this call comes back empty (with its own, correct "not <original
  // class>" disclosure) -- without this flag, this function's tail would fill in Wave1 rows first,
  // and the outer caller would then wrap that already-final, already-disclosed result a SECOND
  // time (a nonsensical doubled whyMatched string, and an entityClass/row mismatch), instead of
  // running its own single, correctly-worded fallback.
  allowWave1Fallback = true,
): Promise<InsuranceAskResult> {
  const q = parsed.query;
  const state = q.jurisdiction?.state;
  const official = Boolean(q.loaAsOfficialObservation && state && state !== 'FL' && q.linesOfAuthority?.length);
  if (official) return listAgenciesOfficialLoa(parsed, started);

  if (!q.nameQuery && !q.linesOfAuthority?.length) {
    const published = await listPublishedDirectoryAgencies(parsed, started, state);
    if (published) return published;
  }

  const page = q.page;
  const pageSize = q.pageSize ?? INSURANCE_ASK_PAGE_SIZE;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  let query = db()
    .from('national_entities')
    .select(
      'id, entity_kind, npn, display_name, legal_name, identity_kind, identity_confidence, license_credentials!inner(id, jurisdiction, regulatory_status, license_number, license_class, source_dataset, source_observed_at, entity_kind)',
      { count: 'exact' },
    )
    .eq('entity_kind', 'agency')
    .eq('license_credentials.entity_kind', 'agency')
    .order('display_name', { ascending: true })
    .order('npn', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to);
  if (state) query = query.eq('license_credentials.jurisdiction', state);
  if (q.linesOfAuthority?.length) {
    for (const loa of q.linesOfAuthority) {
      query = query.ilike('license_credentials.license_class', `%${loa}%`);
    }
  }
  if (q.nameQuery) query = query.ilike('display_name', `%${q.nameQuery.slice(0, 80)}%`);
  const { data, count } = await query;
  const rows = (data ?? []) as EntityRow[];
  const results = rows.map((row) => cardFromEntity(row, q.linesOfAuthority ?? []));
  const result = finish(
    parsed,
    results,
    count ?? results.length,
    started,
    q.jurisdiction ? `${q.jurisdiction.meaning} = ${q.jurisdiction.state}` : 'agency credential list',
  );
  if (!results.length && state === 'FL' && q.linesOfAuthority?.length) {
    result.limitations = [
      'Florida DFS agency credentials are typically license class “AGENCY LICENSE.” Official Florida LOA observation rows = 0. Property / Casualty / Life / Health in Florida DFS are individual license-class texts, not an agency LOA codebook, and not appointments. Empty is not “no agencies have that authority.”',
      ...LIMITATIONS,
    ];
    return result;
  }
  // TH-DISCOVERY-PARITY-001B: this extract's regulatory-credential bulk data only covers
  // FL/TX/MA/OH/VT (CREDENTIAL_STATES). A resolved state OUTSIDE that set legitimately has zero
  // rows here -- that used to just render as an honest-looking but unhelpful empty result, even
  // though a real, verified public agency directory (the same source backing /directory and the
  // ZIP-based directory mode) separately covers this geography. Broaden to it, scoped to the
  // resolved city when we have one (more precise) or the state otherwise, before returning empty.
  if (!results.length && state && !(CREDENTIAL_STATES as readonly string[]).includes(state)) {
    const directory = await broadenAgencyToPublicDirectory(parsed, started, state, q.requestedCity);
    if (directory) return directory;
    // TH-DISCOVERY-PARITY-001B: the separate public agency directory can also legitimately have
    // nothing for this resolved city/state (a real data-coverage gap, not a code bug) -- e.g.
    // "insurance broker Orange County California" or "auto insurance providers in WA" with no
    // city text to scope by. Without this, a direct agency-class request in an unsupported
    // jurisdiction dead-ended at a bare zero-provider NO_MATCH here, even though the same
    // "show real broader inventory, honestly labeled" fallback already exists one layer up (via
    // broadenUnsupportedClassToAgencies) for person/legal-insurer requests that get broadened INTO
    // agencies. Apply the identical last-resort tier here so a plain agency request never dead-ends
    // any harder than the person/insurer paths that route through it.
    if (allowWave1Fallback) {
      const reason = `${state} insurance-agency regulatory-credential bulk data has not been acquired for this extract, and the separate public verified agency directory has no recorded listings for the requested geography either -- this is a research-source gap, not zero agencies.`;
      const national = wave1NationalFallback(parsed, started, reason, 'insurance agencies', state, false);
      if (national) return national;
    }
  }
  return result;
}

async function loadPublishedDirectoryPage(
  state: string,
  city: string | undefined,
  limit: number,
  offset: number,
): Promise<{ results: AskCard[]; total: number; place: string } | undefined> {
  try {
    const { getProviders } = await import('@/lib/providers/queries');
    const byCity = city
      ? await getProviders({ city: city.toUpperCase(), limit, offset })
      : { providers: [], total: 0 };
    const usedCity = byCity.total > 0 || byCity.providers.length > 0;
    const chosen = usedCity ? byCity : await getProviders({ state, limit, offset });
    if (!chosen.providers.length && !(chosen.total > 0)) return undefined;
    const place = usedCity && city ? `${city}, ${state}` : state;
    const results: AskCard[] = chosen.providers.map((p) => ({
      entityId: p.id,
      entityClass: 'agency',
      displayName: p.name,
      npn: null,
      naicCode: null,
      credentialJurisdiction: p.license_state ?? p.state ?? null,
      credentialStatus: null,
      licenseNumber: p.license_number ?? null,
      licenseClass: null,
      loas: Array.isArray(p.insurance_types) ? p.insurance_types.map(String) : [],
      sourceDataset: 'ins-directory-providers',
      sourceObservedAt: p.license_checked_at ?? null,
      href: `/providers/${p.slug}`,
      publicationNote: 'PUBLIC_PROFILE',
      whyMatched: `Published public-directory listing for ${place}. A recorded address is not a confirmed service area, license, or line of authority.`,
    }));
    return { results, total: chosen.total, place };
  } catch {
    return undefined;
  }
}

/**
 * INS-UX-NAV-SEARCH-001: page-1 (and later pages) of a broad state discovery prefer published
 * /providers/<slug> directory listings over unlinked alphabetical national_entities rows.
 * Returns undefined when the directory has nothing so listAgencies can fall through to the graph.
 */
async function listPublishedDirectoryAgencies(
  parsed: ParsedInsuranceAsk,
  started: number,
  state: string | undefined,
): Promise<InsuranceAskResult | undefined> {
  if (!state) return undefined;
  const pageSize = parsed.query.pageSize ?? INSURANCE_ASK_PAGE_SIZE;
  const page = parsed.query.page;
  const offset = (page - 1) * pageSize;
  const loaded = await loadPublishedDirectoryPage(state, parsed.query.requestedCity, pageSize, offset);
  if (!loaded?.results.length) return undefined;
  const result = finish(
    parsed,
    loaded.results,
    loaded.total,
    started,
    `Published verified agency directory for ${loaded.place} (preferred over unlinked graph identities)`,
  );
  result.provenance.sourceFamily = 'InsuranceTrustHub verified public agency directory';
  result.provenance.geographyMeaning = `Recorded public-directory address in ${loaded.place}; not service territory`;
  result.limitations = [
    `These results are published public-directory listings with verified /providers/ profiles, not the full alphabetical credential graph. A recorded address is not a confirmed service area.`,
    ...result.limitations,
  ];
  result.coverageState = 'PARTIAL';
  result.entityClass = 'agency';
  return result;
}

/**
 * TH-DISCOVERY-PARITY-001B: real, geography-aware broadening into InsuranceTrustHub's separate
 * public verified-agency directory (lib/providers/queries.ts's `providers` table -- the same
 * source behind /directory and executeDirectoryMode's ZIP lookups above). Tries the resolved city
 * first (more precise; this table's `cities` coverage is broader than its verified `states_licensed`
 * coverage) and falls back to the resolved state. Returns undefined (never throws) when neither
 * yields a row, so callers can fall through to their own next tier.
 */
async function broadenAgencyToPublicDirectory(
  parsed: ParsedInsuranceAsk,
  started: number,
  state: string,
  city: string | undefined,
): Promise<InsuranceAskResult | undefined> {
  try {
    const { getProviders } = await import('@/lib/providers/queries');
    const pageSize = parsed.query.pageSize ?? INSURANCE_ASK_PAGE_SIZE;
    const byCity = city ? await getProviders({ city: city.toUpperCase(), limit: pageSize, offset: 0 }) : { providers: [], total: 0 };
    const usedCity = byCity.providers.length > 0;
    const chosen = usedCity ? byCity : await getProviders({ state, limit: pageSize, offset: 0 });
    if (!chosen.providers.length) return undefined;
    // TH-DISCOVERY-PARITY-001B-REVIEW2: `place` must reflect which query actually produced
    // `chosen`, not just whether a city was requested -- when the by-city lookup came back empty
    // and this fell back to the state-wide query, the returned rows are NOT confirmed to be in
    // `city` at all, so labeling every one of them "near {city}, {state}" would be a false
    // geography claim on the state-wide fallback rows themselves.
    const place = usedCity && city ? `${city}, ${state}` : state;
    const results: AskCard[] = chosen.providers.map((p) => ({
      entityId: p.id,
      entityClass: 'agency',
      displayName: p.name,
      npn: null,
      naicCode: null,
      credentialJurisdiction: p.license_state ?? p.state ?? null,
      credentialStatus: null,
      licenseNumber: p.license_number ?? null,
      licenseClass: null,
      loas: [],
      sourceDataset: 'ins-directory-providers',
      sourceObservedAt: p.license_checked_at ?? null,
      href: `/providers/${p.slug}`,
      publicationNote: 'PUBLIC_PROFILE',
      whyMatched: `Recorded public-directory listing for ${place}. This is a separate public directory source from the regulatory credential graph -- a recorded address is not a confirmed service area, license, or line of authority, and is not asserted to be specific to any requested product.`,
    }));
    const result = finish(
      parsed,
      results,
      chosen.total,
      started,
      `Public verified agency directory near ${place} (separate from the regulatory credential graph)`,
    );
    result.provenance.sourceFamily = 'InsuranceTrustHub verified public agency directory';
    result.provenance.geographyMeaning = `Recorded public-directory address near ${place}; not service territory`;
    result.limitations = [
      `${state} insurance-agency regulatory-credential bulk data has not been acquired for this extract -- this is not zero agencies, it is a research-source gap. These results are from the separate public verified directory near ${place} (recorded address, not credential jurisdiction, and not a confirmed service area).`,
      ...result.limitations,
    ];
    result.coverageState = 'PARTIAL';
    result.entityClass = 'agency';
    return result;
  } catch {
    return undefined;
  }
}

/**
 * Corrects the interpretation panel when a requested official line of authority is NOT actually
 * established by the broader/fallback rows a caller is about to show (e.g. a Wave-1 national
 * insurer cohort, which never carries any LOA). Without this, a query like "life insurance agents
 * around Denver" could show its parsed "LOA / credential class: Life" line next to results that
 * have nothing to do with Life authority -- the exact silent-mismatch danger this ticket exists to
 * close. Replaces (never just appends to) any existing "LOA / credential class" line so the panel
 * never shows two contradictory claims at once.
 */
function withLoaMismatchDisclosure(parsed: ParsedInsuranceAsk, loas: string[] | undefined): ParsedInsuranceAsk {
  if (!loas?.length) return parsed;
  return {
    ...parsed,
    interpretation: [
      ...parsed.interpretation.filter((l) => l.label !== 'LOA / credential class'),
      {
        label: 'LOA / credential class',
        value: `${loas.join(' + ')} -- requested, but NOT established for this broader result. Do not treat these rows as ${loas.join('/')}-qualified.`,
      },
    ],
  };
}

async function listAgenciesOfficialLoa(parsed: ParsedInsuranceAsk, started: number): Promise<InsuranceAskResult> {
  const q = parsed.query;
  const state = q.jurisdiction!.state;
  const loas = q.linesOfAuthority ?? [];
  const primary = loas[0]!;
  const page = q.page;
  const pageSize = q.pageSize ?? INSURANCE_ASK_PAGE_SIZE;
  const from = (page - 1) * pageSize;
  // The maintained issuer-dataset contract establishes LOA jurisdiction. Both predicates run before pagination.
  if (loas.length > 1 && q.loaMatch !== 'all') {
    q.mode = 'fail_closed'; q.terminalState = 'NEEDS_CLARIFICATION'; q.coverageState = 'UNSUPPORTED';
    q.failReason = 'Select one official line of authority, or explicitly request all listed lines. An alternative-line cohort is not executed by this source query; no requested line was discarded.';
    return emptyBase(parsed, started);
  }
  const requestedLoas = q.loaMatch === 'all' ? loas : [primary];
  const embeds = requestedLoas.map((_, i) => `loa${i}:loa_observations!inner(official_text, source_dataset, source_observed_at)`).join(',');
  function selectLoa(head: boolean) {
    let query = db().from('national_entities').select(
      `id, entity_kind, npn, display_name, legal_name, identity_kind, identity_confidence, license_credentials!inner(id, jurisdiction, regulatory_status, license_number, license_class, source_dataset, source_observed_at, entity_kind), ${embeds}`,
      head ? { count: 'exact', head: true } : undefined,
    ).eq('entity_kind', 'agency').eq('license_credentials.jurisdiction', state);
    requestedLoas.forEach((loa, i) => { query = query.ilike(`loa${i}.official_text`, `%${escapeNamePattern(loa)}%`).in(`loa${i}.source_dataset`, loaSourceDatasetsForJurisdiction(state)); });
    return head ? query : query.order('display_name', {ascending:true}).order('id', {ascending:true}).range(from, from + pageSize - 1);
  }
  const { data } = await selectLoa(false);
  const countKey = askCacheKey(['agency', 'official-loa', state, ...requestedLoas, q.loaMatch]);
  let count = sourceContext.getStore() ? undefined : cacheGetCount(countKey);
  if (count === undefined) {
    const counted = await selectLoa(true);
    if (counted.count === null) throw new Error('Insurance research count source unavailable');
    count = counted.count;
    if (!sourceContext.getStore()) cacheSetCount(countKey, count);
  }
  const rows = ((data ?? []) as EntityRow[]).map(row => ({ ...row, loa_observations: requestedLoas.flatMap((_, i) => (row as unknown as Record<string, NonNullable<EntityRow['loa_observations']>>)[`loa${i}`] ?? []) }));
  const results = rows.map((row) => cardFromEntity(row, loas, true));
  return finish(
    parsed,
    results,
    count ?? results.length,
    started,
    `official LOA observation text in ${state} (not appointment; not a national codebook)`,
  );
}

function cardFromEntity(row: EntityRow, wantedLoas: string[], official = false): AskCard {
  const creds = asArray(row.license_credentials);
  const cred = creds[0];
  const officialLoas = asArray(row.loa_observations).map((l) => l.official_text);
  const classText = cred?.license_class ?? '';
  const displayLoas = official
    ? officialLoas
    : officialLoas.length
      ? officialLoas
      : wantedLoas.filter((loa) => classText.toLowerCase().includes(loa.toLowerCase()));
  return {
    entityId: row.id,
    entityClass: 'agency',
    displayName: row.display_name || row.legal_name || 'Unnamed agency',
    npn: row.npn,
    naicCode: null,
    credentialJurisdiction: cred?.jurisdiction ?? null,
    credentialStatus: cred?.regulatory_status ?? null,
    licenseNumber: cred?.license_number ?? null,
    licenseClass: cred?.license_class ?? null,
    loas: displayLoas,
    sourceDataset: cred?.source_dataset ?? null,
    sourceObservedAt: cred?.source_observed_at ?? asArray(row.loa_observations)[0]?.source_observed_at ?? null,
    href: null,
    publicationNote: 'Research identity — public graph-agency profile is not currently published.',
    whyMatched: whyAgency(row, cred, wantedLoas.length ? wantedLoas : displayLoas),
  };
}

function classOf(kind: string): AskCard['entityClass'] {
  if (kind === 'person') return 'person';
  if (kind === 'legal_insurer') return 'insurer';
  if(kind === 'agency')return 'agency';
  throw new Error('Unsupported source identity class');
}

function emptyBase(parsed: ParsedInsuranceAsk, started: number): InsuranceAskResult {
  return {
    contract: INSURANCE_ASK_CONTRACT,
    queryText: parsed.raw,
    parsed,
    resultType: parsed.query.mode,
    entityClass: parsed.query.entityClass ?? null,
    results: [],
    counts: [],
    pagination: { page: parsed.query.page, pageSize: parsed.query.pageSize ?? INSURANCE_ASK_PAGE_SIZE, total: 0, hasMore: false },
    provenance: {
      sourceFamily: 'InsuranceTrustHub national identity graph',
      geographyMeaning: parsed.query.jurisdiction
        ? `${parsed.query.jurisdiction.meaning} = ${parsed.query.jurisdiction.state}`
        : 'Not geography-filtered',
      officialAsOf: 'Source credential clocks',
      grain: parsed.query.entityClass ?? parsed.query.mode,
      exclusions: LIMITATIONS,
    },
    limitations: LIMITATIONS,
    elapsedMs: Date.now() - started,
    coverageState: parsed.query.coverageState ?? (
      parsed.query.terminalState === 'NEEDS_CLARIFICATION' || parsed.query.refinement
        ? 'PARTIAL'
        : parsed.query.mode === 'fail_closed' ? 'UNSUPPORTED' : 'KNOWN'
    ),
  };
}

function finish(
  parsed: ParsedInsuranceAsk,
  results: AskCard[],
  total: number,
  started: number,
  grain: string,
  counts: AskCountRow[] = [],
): InsuranceAskResult {
  const page = parsed.query.page;
  const pageSize = parsed.query.pageSize ?? INSURANCE_ASK_PAGE_SIZE;
  return {
    contract: INSURANCE_ASK_CONTRACT,
    queryText: parsed.raw,
    parsed,
    resultType: parsed.query.mode,
    entityClass: parsed.query.entityClass ?? (new Set(results.map(r=>r.entityClass)).size === 1 ? results[0]?.entityClass ?? null : null),
    results,
    counts: counts.length ? counts : total ? [{ label: 'Matching research identities', value: total, grain }] : [],
    pagination: {
      page,
      pageSize,
      total,
      hasMore: page * pageSize < total,
    },
    provenance: {
      sourceFamily: 'national_entities with source-native credential or evidence observations',
      geographyMeaning: parsed.query.jurisdiction
        ? `${parsed.query.jurisdiction.meaning} = ${parsed.query.jurisdiction.state}`
        : 'Not geography-filtered',
      officialAsOf: results[0]?.sourceObservedAt ?? 'See credential source_observed_at',
      grain,
      exclusions: LIMITATIONS,
    },
    limitations: LIMITATIONS,
    elapsedMs: Date.now() - started,
    coverageState: parsed.query.coverageState ?? 'KNOWN',
  };
}

export function publicAskPayload(result: InsuranceAskResult) {
  return {
    contract: result.contract,
    capability: {
      federatedExecution: 'execute',
      askStatus: 'live',
      entityClasses: ['person', 'agency', 'insurer'],
    },
    terminalState: result.terminalState,
    candidateSelection: result.candidateSelection,
    candidateTruncated: result.candidateTruncated,
    nameCandidateWindow: result.nameCandidateWindow,
    recoveryActions: result.recoveryActions,
    interpretation: result.parsed.interpretation,
    query: {
      ...result.parsed.query,
      mode: result.parsed.query.mode,
      entityClass: result.parsed.query.entityClass,
      jurisdiction: result.parsed.query.jurisdiction,
      identifier: result.parsed.query.identifier,
      linesOfAuthority: result.parsed.query.linesOfAuthority,
      evidenceFamily: result.parsed.query.evidenceFamily,
      failReason: result.parsed.query.failReason,
      alternatives: result.parsed.query.alternatives,
      definitionId: result.parsed.query.definitionId,
      page: result.parsed.query.page,
    },
    resultType: result.resultType,
    entityClass: result.entityClass,
    results: result.results.map((row) => ({
      entityClass: row.entityClass,
      name: row.displayName,
      npn: row.npn,
      naicCode: row.naicCode,
      credentialJurisdiction: row.credentialJurisdiction,
      credentialStatus: row.credentialStatus,
      loas: row.loas,
      sourceObservedAt: row.sourceObservedAt,
      href: row.href,
      publicationNote: row.publicationNote,
      whyMatched: row.whyMatched,
      recordedPlace: row.recordedPlace ?? null,
      publicPhone: row.publicPhone ?? null,
      publicEmail: row.publicEmail ?? null,
      credentialFacts: row.credentialFacts ?? null,
      evidenceFamily: row.evidenceFamily,
      planYear: row.planYear,
      matchEvidence: row.matchEvidence,
      selectionHref: row.selectionHref,
    })),
    counts: result.counts,
    pagination: result.pagination,
    provenance: result.provenance,
    limitations: result.limitations,
    elapsedMs: result.elapsedMs,
    coverageState: result.coverageState,
    definition: result.parsed.query.definitionId ? ASK_DEFINITIONS[result.parsed.query.definitionId] : undefined,
  };
}

/** Source access for the ONE name engine (lib/insurance-ask/name-candidates.ts). Reads only. */
function nameSource(): NameSource {
  const columns = 'id, entity_kind, npn, display_name, legal_name, identity_kind, identity_confidence';
  return {
    async agenciesExact(field, name, from, to) {
      const { data } = await db().from('national_entities').select(columns).eq('entity_kind', 'agency').ilike(field, escapeNamePattern(name)).order(field).order('id').range(from, to);
      return (data ?? []) as AgencySourceRow[];
    },
    async agenciesContainingTokens(field, tokens, from, to) {
      let query = db().from('national_entities').select(columns).eq('entity_kind', 'agency');
      for (const token of tokens) query = query.ilike(field, `%${escapeNamePattern(token)}%`);
      const { data } = await query.order(field).order('id').range(from, to);
      return (data ?? []) as AgencySourceRow[];
    },
    // Publication-permitted Wave-1 cohort ONLY; no expansion to unpublished profiles. Every published
    // insurer is handed to the engine so the ONE name predicate decides (match first): the older
    // searchPublishedInsurers prefilter needs 8+ characters for a containment hit and so dropped
    // published insurers that satisfy matchSourceName through a shorter distinctive word.
    publishedInsurers() {
      return publishedInsurers().map((row) => ({ entityId: row.entity_id, canonicalLegalName: row.canonical_legal_name, naicCode: row.naic_cocode }));
    },
  };
}

function cardForNameCandidate(candidate: NameCandidate, name: string): AskCard | null {
  if (candidate.entityClass === 'agency') {
    const row = candidate.agency!, card = cardFromEntity(row as EntityRow, []);
    card.matchEvidence = { method: candidate.match.method, field: candidate.match.field, value: candidate.match.value, requested: name, entityId: row.id, entityClass: 'agency', source: 'national_entities source legal/display name', normalization: candidate.match.normalization };
    card.whyMatched = `Name candidate: requested "${name}" matches source ${candidate.match.field} "${candidate.match.value}" (${candidate.match.method}). NPN ${row.npn ?? 'not recorded'} identifies the source agency; similarity is not a license or appointment finding.`;
    return card;
  }
  const published = publishedByNaic(candidate.insurer!.naicCode); if (!published) return null;
  const card = insurerCard(published);
  card.matchEvidence = { method: candidate.match.method, field: 'canonical_legal_name', value: published.canonical_legal_name, requested: name, entityId: published.entity_id, entityClass: 'insurer', source: 'ins-insurer-006-wave1', normalization: candidate.match.normalization };
  card.whyMatched = `Name candidate: requested "${name}" matches source canonical_legal_name "${published.canonical_legal_name}" (${candidate.match.method}); NAIC company code ${published.naic_cocode}. This is not a consumer-brand or agency association.`;
  return card;
}

const CREDENTIAL_COLUMNS = 'entity_id, jurisdiction, regulatory_status, license_number, license_class, source_dataset, source_observed_at';

function assignPrimaryCredential(card: AskCard, credential: CredentialRow) {
  card.credentialJurisdiction = credential.jurisdiction ?? null;
  card.credentialStatus = credential.regulatory_status ?? null;
  card.licenseNumber = credential.license_number ?? null;
  card.licenseClass = credential.license_class ?? null;
  card.sourceDataset = credential.source_dataset ?? card.sourceDataset;
  card.sourceObservedAt = credential.source_observed_at ?? null;
}

async function readCertifiedBridges(entityIds: string[]): Promise<BridgeRow[]> {
  const { data } = await db()
    .from('provider_entity_bridges')
    .select('provider_id, entity_id, confidence, match_method')
    .in('entity_id', entityIds)
    .eq('confidence', 'CONFIRMED')
    .eq('match_method', 'exact_npn')
    .limit(entityIds.length * BRIDGES_PER_ENTITY);
  return ((data ?? []) as BridgeRow[]).filter((row) => entityIds.includes(row.entity_id) && isCertifiedExactNpnBridge(row, row.entity_id));
}

async function readProviderSlugs(providerIds: string[]): Promise<ProviderSlugRow[]> {
  const { data } = await db().from('providers').select('id, slug').in('id', providerIds).limit(providerIds.length);
  return (data ?? []) as ProviderSlugRow[];
}

async function readCredentials(entityIds: string[], kind: 'active' | 'sourced' | 'unknown'): Promise<CredentialRow[]> {
  let query = db().from('license_credentials').select(CREDENTIAL_COLUMNS).in('entity_id', entityIds);
  if (kind === 'active') query = query.eq('regulatory_status', 'active').limit(entityIds.length * ACTIVE_CREDENTIALS_PER_ENTITY);
  else if (kind === 'sourced') query = query.neq('regulatory_status', 'unknown').limit(entityIds.length * OTHER_CREDENTIALS_PER_ENTITY);
  else query = query.eq('regulatory_status', 'unknown').order('jurisdiction', { ascending: true }).limit(entityIds.length * UNKNOWN_CREDENTIALS_PER_ENTITY);
  const { data } = await query;
  return (data ?? []) as CredentialRow[];
}

async function readPublicContacts(entityIds: string[]): Promise<ContactRow[]> {
  const { data } = await db()
    .from('contact_observations')
    .select('entity_id, contact_kind, value, public_eligible')
    .in('entity_id', entityIds)
    .eq('public_eligible', true)
    .limit(entityIds.length * PUBLIC_CONTACTS_PER_ENTITY);
  return ((data ?? []) as ContactRow[]).filter((row) => row.public_eligible === true);
}

/**
 * INS-UX-NAV-SEARCH-001: attach verified /providers/<slug> links to unlinked agency cards.
 * Uses only CONFIRMED exact_npn provider_entity_bridges. Never synthesizes slugs.
 * Skips directory cards, cards that already have a href, and name-search cards that
 * already ran projectAgencyCards (matchEvidence).
 */
async function attachVerifiedProviderHrefs(result: InsuranceAskResult): Promise<void> {
  const cards = result.results.filter(
    (card) =>
      card.entityClass === 'agency' &&
      card.href == null &&
      card.sourceDataset !== 'ins-directory-providers' &&
      !card.matchEvidence &&
      Boolean(card.entityId),
  );
  if (!cards.length) return;
  try {
    const entityIds = [...new Set(cards.map((card) => card.entityId))];
    const bridges = await readCertifiedBridges(entityIds);
    const providerIds = [...new Set(bridges.map((row) => row.provider_id))];
    if (!providerIds.length) return;
    const providers = await readProviderSlugs(providerIds);
    for (const card of cards) {
      const projected = projectCertifiedAgency({
        entityId: card.entityId,
        bridges,
        providers,
        credentials: [],
        contacts: [],
      });
      if (projected?.href) {
        card.href = projected.href;
        card.publicationNote = null;
      }
    }
  } catch {
    // A projection miss leaves cards unlinked; never invent a slug.
  }
}

/**
 * One bridge read for the agency cards in this window, then at most one read each
 * for provider slugs, public contacts, and the three credential batches.
 * Contacts, place, and /providers/{slug} are applied only for a certified exact-NPN bridge.
 * Selection still chooses an ACTIVE credential when the agency has no such bridge.
 */
async function projectAgencyCards(cards: AskCard[], mode: 'window' | 'selection'): Promise<void> {
  const agencies = cards.filter((card) => card.entityClass === 'agency' && card.entityId);
  const entityIds = [...new Set(agencies.map((card) => card.entityId))];
  if (!entityIds.length) return;
  const bridges = await readCertifiedBridges(entityIds);
  const bridgedIds = [...new Set(bridges.map((row) => row.entity_id))];
  const credentialIds = mode === 'selection' ? entityIds : bridgedIds;
  if (!credentialIds.length) return;
  const providerIds = [...new Set(bridges.map((row) => row.provider_id))];
  const [providers, active, sourced, unknowns, contacts] = await Promise.all([
    providerIds.length ? readProviderSlugs(providerIds) : Promise.resolve([]),
    readCredentials(credentialIds, 'active'),
    readCredentials(credentialIds, 'sourced'),
    readCredentials(credentialIds, 'unknown'),
    bridgedIds.length ? readPublicContacts(bridgedIds) : Promise.resolve([]),
  ]);
  for (const card of agencies) {
    const credentials = [...active, ...sourced, ...unknowns].filter((row) => row.entity_id === card.entityId);
    const projected = projectCertifiedAgency({ entityId: card.entityId, bridges, providers, credentials, contacts });
    if (projected) {
      if (projected.primary) assignPrimaryCredential(card, projected.primary);
      card.recordedPlace = projected.recordedPlace;
      card.publicPhone = projected.publicPhone;
      card.publicEmail = projected.publicEmail;
      card.credentialFacts = projected.credentialFacts;
      if (projected.href) {
        card.href = projected.href;
        card.publicationNote = null;
      }
      continue;
    }
    const primary = selectDisplayCredentials(credentials)[0];
    if (mode === 'selection' && primary) assignPrimaryCredential(card, primary);
  }
}

export type InsuranceNameCandidateSearch = { stream: NameCandidateStream; window: NameCandidateWindow; cards: AskCard[] };
/**
 * TH-SEARCH-R1-019F: the single entry every surface uses for organization-name candidates.
 * Native /ask reaches it through lookupNameCandidates; the structured operations call it directly.
 * `q`/`options` are only used to mint the hub-owned selection link for each candidate.
 */
export async function searchInsuranceNameCandidates(input: { name: string; entityClass?: 'agency' | 'insurer' | 'person'; page: number; limit: number; q: string; options?: InsuranceRequestOptions; project?: boolean }): Promise<InsuranceNameCandidateSearch> {
  if (!sourceContext.getStore() && !isSupabaseAdminConfigured()) throw new Error('Insurance research source unavailable');
  const stream = await collectInsuranceNameCandidates(nameSource(), { name: input.name, entityClass: input.entityClass });
  const { window, candidates } = nameCandidateWindow(stream, input.page, input.limit);
  const cards = candidates.flatMap((candidate) => { const card = cardForNameCandidate(candidate, input.name); if (!card) return []; card.selectionHref = insuranceAskHref({ q: input.q, options: input.options, selected: card.entityId }); return [card]; });
  if (input.project !== false) await projectAgencyCards(cards, 'window');
  return { stream, window, cards };
}

async function lookupNameCandidates(parsed: ParsedInsuranceAsk, started: number): Promise<InsuranceAskResult> {
  const q = parsed.query, name = q.nameQuery!, tokens = distinctiveNameTokens(name);
  if (!tokens.length) return { ...emptyBase(parsed, started), terminalState: 'NEEDS_CLARIFICATION', limitations: ['Enter a distinctive company name. Generic insurance/agency/company words do not identify a business.', ...LIMITATIONS] };
  const limit = Math.min(q.pageSize ?? NAME_CANDIDATE_WINDOW, NAME_CANDIDATE_WINDOW);
  const { stream, window, cards: candidates } = await searchInsuranceNameCandidates({ name, entityClass: q.entityClass, page: q.page, limit, q: parsed.raw, options: q.requestOptions, project: !q.selectedEntity });
  if(q.selectedEntity){
    // Revalidated against the WHOLE current candidate stream of this request, never just one window.
    const selected=revalidateSelection(stream,q.selectedEntity), chosen=selected?cardForNameCandidate(selected,name):null;
    if(!chosen)return {...emptyBase(parsed,started),terminalState:'NEEDS_CLARIFICATION',limitations:['The selected identity is not a current candidate for this request. Refine or select again.',...LIMITATIONS]};
    if(q.requestedTask==='appointment'){
      if(!chosen.npn||!q.appointerName)return {...finish(parsed,[chosen],1,started,'Selected source identity'),terminalState:'NEEDS_CLARIFICATION',limitations:['Appointment research requires the selected NPN and an appointing entity. No LOA substitution was made.',...LIMITATIONS]};
      const result=await lookupAppointment({...parsed,query:{...q,identifier:{type:'npn',value:chosen.npn},evidenceFamily:'appointment'}},started);
      if(!result.results.length)result.results=[chosen];
      result.terminalState ??= 'EVIDENCE_RESULT';return result;
    }
    if (chosen.entityClass === 'agency') await projectAgencyCards([chosen], 'selection');
    return {...finish(parsed,[chosen],1,started,'Server-revalidated selected source identity'),terminalState:'IDENTITY_FOUND'};
  }
  const bounded = window.completeness === 'SCAN_BOUND_REACHED';
  // `total` is the computed count of distinct matched identities when the source was read to its end;
  // otherwise only what this request has actually established -- never presented as a census.
  const established = window.matchedCount ?? stream.candidates.length;
  const result=finish(parsed,candidates,established,started,'Displayed source-name candidates; not an exhaustive market count');
  result.pagination={page:window.page,pageSize:window.limit,total:established,hasMore:window.hasMore};
  result.nameCandidateWindow=window;
  result.candidateSelection=Boolean(stream.candidates.length);result.candidateTruncated=window.hasMore||bounded;
  result.counts = candidates.length ? [{label:'Displayed source-name candidates',value:candidates.length,grain:'Bounded candidate identities; not an exhaustive market count'}] : [];
  result.terminalState=stream.candidates.length||bounded?'NEEDS_CLARIFICATION':'NO_MATCH';
  result.limitations=[...(window.hasMore?['More matching source-name candidates are available in the next window. Candidates are shown 10 at a time; no uniqueness is asserted.']:[]),...(bounded?['The name is broad enough that the source scan bound was reached. Refine the name; no total is asserted and this is not a complete list.']:[]),'Agency graph names and published Wave-1 legal-insurer names are searched separately. Display names are not assumed to be official DBAs.',...LIMITATIONS];
  return result;
}

export async function executeInsuranceRequest(input: URLSearchParams | Record<string,string|string[]|undefined>): Promise<InsuranceAskResult> {
 const request = readInsuranceRequest(input);
 if(request.error)return {...emptyBase(invalidResearch(request.raw,request.error),Date.now()),terminalState:'INVALID_INPUT',recoveryActions:[]};
 return executeInsuranceAsk(request.raw,request.page,INSURANCE_ASK_PAGE_SIZE,request.options);
}

function publishedByNaic(code:string):PublishedInsurer|undefined { const fixtures=sourceContext.getStore()?.insurers; return fixtures ? fixtures.find(x=>x.naic_cocode===code) : getPublishedByNaic(code)??undefined; }
function publishedInsurers(): readonly PublishedInsurer[] { return sourceContext.getStore()?.insurers ?? listPublishedInsurers(); }
function publishedSearch(name:string) { const fixtures=sourceContext.getStore()?.insurers; return fixtures ? searchLegalInsurers(name,fixtures.map(x=>({entityId:x.entity_id,legalName:x.canonical_legal_name,naicCode:x.naic_cocode,domicile:null}))) : searchPublishedInsurers(name); }
