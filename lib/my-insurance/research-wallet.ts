/**
 * Phase 11 — Research wallet (coverage shortlists for cross-device continuity).
 * Guest: localStorage. Signed-in: optional cloud JSON blob (Supabase).
 * Not a claims portal; not sold as leads.
 */

import { newId, nowIso } from '@/lib/my-insurance/plan-types';
import {
  activeAccountPartition,
  isOpaqueAccountId,
  readAccountScopedItem,
  readGuestItem,
  readPartitionedItem,
  removeAccountScopedItem,
  removeGuestItem,
  removePartitionedItem,
  WALLET_UNSYNCED_KEY,
  writeAccountScopedItem,
  writeGuestItem,
  writePartitionedItem,
} from '@/lib/my-insurance/device-partition';
import { normalizePlanOwner, ownerForNewPlan, staleAccountWrite } from '@/lib/my-insurance/plan-owner';
import { guestRowEligibleForAccountUpload } from '@/lib/my-insurance/local-merge';
import {
  loadAccountOverflow,
  pullOverflowRows,
  pushAccountOverflow,
  replaceWalletOverflow,
} from '@/lib/my-insurance/account-overflow';

export const RESEARCH_WALLET_KEY = 'ith:research-wallet:v1';
export const RESEARCH_WALLET_EVENT = 'ith-research-wallet';

export type WalletSavedPlan = {
  id: string;
  planId: string;
  planYear: number;
  name: string;
  issuerName: string;
  metalLevel?: string | null;
  planType?: string | null;
  premiumMonthly?: number | null;
  xrayPath: string;
  zip?: string | null;
  savedAt: string;
  source: string;
  notes?: string | null;
  owner?: string;
};

export type WalletSavedDoctor = {
  id: string;
  npi: string;
  name: string;
  specialty?: string | null;
  marketZip?: string | null;
  savedAt: string;
  owner?: string;
};

export type WalletSavedDrug = {
  id: string;
  rxcui: string;
  name: string;
  strength?: string | null;
  savedAt: string;
  owner?: string;
};

export type WalletPreferences = {
  zip?: string | null;
  year?: number | null;
  scenario?: string | null;
  countyPath?: string | null;
  stateCode?: string | null;
  countyName?: string | null;
  customCare?: {
    primaryCareVisits?: number;
    specialistVisits?: number;
    erVisits?: number;
    genericRxMonths?: number;
    brandRxMonths?: number;
    imagingOrProcedure?: boolean;
  } | null;
};

export type ResearchWallet = {
  version: 1;
  updatedAt: string;
  plans: WalletSavedPlan[];
  doctors: WalletSavedDoctor[];
  drugs: WalletSavedDrug[];
  preferences: WalletPreferences;
  notes: string;
  notesOwner?: string;
  owner?: string;
};

export const MAX_PLANS = 40;
export const MAX_DOCTORS = 20;
export const MAX_DRUGS = 30;
export const MAX_NOTES = 2000;
export const WALLET_FULL_MESSAGE = 'Your wallet is full, remove one to add another';

export type WalletMergeLeftover = {
  plans: WalletSavedPlan[];
  doctors: WalletSavedDoctor[];
  drugs: WalletSavedDrug[];
  notes: string;
};

export type WalletUnsyncedDelta = {
  plans: WalletSavedPlan[];
  planRemovals: string[];
  doctors: WalletSavedDoctor[];
  doctorRemovals: string[];
  drugs: WalletSavedDrug[];
  drugRemovals: string[];
  notes?: string;
  notesTouched: boolean;
  preferences?: WalletPreferences;
  preferencesTouched: boolean;
};

function planIdentity(plan: Pick<WalletSavedPlan, 'planYear' | 'planId'>): string {
  return `${plan.planYear}:${plan.planId}`;
}

function emptyWalletUnsynced(): WalletUnsyncedDelta {
  return {
    plans: [],
    planRemovals: [],
    doctors: [],
    doctorRemovals: [],
    drugs: [],
    drugRemovals: [],
    notesTouched: false,
    preferencesTouched: false,
  };
}

export function snapshotWalletUnsynced(accountId: string): WalletUnsyncedDelta {
  return loadWalletUnsynced(accountId) ?? emptyWalletUnsynced();
}

function sameWalletRow<T>(a: T, b: T): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Drop only the unsynced edits that a finished save already included. */
export function clearWalletUnsyncedIncluded(
  accountId: string,
  included: WalletUnsyncedDelta | null | undefined,
): void {
  if (!isOpaqueAccountId(accountId)) return;
  const current = loadWalletUnsynced(accountId);
  if (!current) return;
  if (!included || walletUnsyncedIsEmpty(included)) {
    saveWalletUnsynced(accountId, current);
    return;
  }
  const dropMatching = <T>(
    rows: T[],
    saved: T[],
    identity: (row: T) => string,
  ): T[] => {
    const savedByKey = new Map(saved.map((row) => [identity(row), row]));
    return rows.filter((row) => {
      const previous = savedByKey.get(identity(row));
      if (!previous) return true;
      return !sameWalletRow(previous, row);
    });
  };
  const next: WalletUnsyncedDelta = {
    plans: dropMatching(current.plans, included.plans, planIdentity),
    planRemovals: current.planRemovals.filter((key) => !included.planRemovals.includes(key)),
    doctors: dropMatching(current.doctors, included.doctors, (row) => row.npi),
    doctorRemovals: current.doctorRemovals.filter((key) => !included.doctorRemovals.includes(key)),
    drugs: dropMatching(current.drugs, included.drugs, (row) => row.rxcui),
    drugRemovals: current.drugRemovals.filter((key) => !included.drugRemovals.includes(key)),
    notesTouched: Boolean(
      current.notesTouched &&
        (!included.notesTouched || current.notes !== included.notes),
    ),
    notes:
      current.notesTouched && (!included.notesTouched || current.notes !== included.notes)
        ? current.notes
        : undefined,
    preferencesTouched: Boolean(
      current.preferencesTouched &&
        (!included.preferencesTouched ||
          JSON.stringify(current.preferences || {}) !== JSON.stringify(included.preferences || {})),
    ),
    preferences:
      current.preferencesTouched &&
      (!included.preferencesTouched ||
        JSON.stringify(current.preferences || {}) !== JSON.stringify(included.preferences || {}))
        ? current.preferences
        : undefined,
  };
  saveWalletUnsynced(accountId, next);
}

export function walletUnsyncedIsEmpty(delta: WalletUnsyncedDelta | null | undefined): boolean {
  if (!delta) return true;
  return (
    delta.plans.length === 0 &&
    delta.planRemovals.length === 0 &&
    delta.doctors.length === 0 &&
    delta.doctorRemovals.length === 0 &&
    delta.drugs.length === 0 &&
    delta.drugRemovals.length === 0 &&
    !delta.notesTouched &&
    !delta.preferencesTouched
  );
}

export function loadWalletUnsynced(accountId: string): WalletUnsyncedDelta | null {
  if (typeof window === 'undefined' || !isOpaqueAccountId(accountId)) return null;
  try {
    const raw = readAccountScopedItem(WALLET_UNSYNCED_KEY, accountId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WalletUnsyncedDelta>;
    if (!parsed || typeof parsed !== 'object') return null;
    const delta: WalletUnsyncedDelta = {
      plans: Array.isArray(parsed.plans) ? parsed.plans : [],
      planRemovals: Array.isArray(parsed.planRemovals) ? parsed.planRemovals : [],
      doctors: Array.isArray(parsed.doctors) ? parsed.doctors : [],
      doctorRemovals: Array.isArray(parsed.doctorRemovals) ? parsed.doctorRemovals : [],
      drugs: Array.isArray(parsed.drugs) ? parsed.drugs : [],
      drugRemovals: Array.isArray(parsed.drugRemovals) ? parsed.drugRemovals : [],
      notes: typeof parsed.notes === 'string' ? parsed.notes : undefined,
      notesTouched: Boolean(parsed.notesTouched),
      preferences:
        parsed.preferences && typeof parsed.preferences === 'object' ? parsed.preferences : undefined,
      preferencesTouched: Boolean(parsed.preferencesTouched),
    };
    return walletUnsyncedIsEmpty(delta) ? null : delta;
  } catch {
    return null;
  }
}

export function saveWalletUnsynced(accountId: string, delta: WalletUnsyncedDelta): void {
  if (typeof window === 'undefined' || !isOpaqueAccountId(accountId)) return;
  if (walletUnsyncedIsEmpty(delta)) {
    removeAccountScopedItem(WALLET_UNSYNCED_KEY, accountId);
    return;
  }
  writeAccountScopedItem(WALLET_UNSYNCED_KEY, accountId, JSON.stringify(delta));
}

/** Clear only after a confirmed cloud save. */
export function clearWalletUnsynced(accountId: string): void {
  if (!isOpaqueAccountId(accountId)) return;
  removeAccountScopedItem(WALLET_UNSYNCED_KEY, accountId);
}

function overlayUnsyncedRows<T>(
  cloud: T[],
  added: T[],
  removals: string[],
  identity: (row: T) => string,
  cap: number,
): { next: T[]; leftover: T[] } {
  const removed = new Set(removals);
  const next = cloud.filter((row) => !removed.has(identity(row)));
  const leftover: T[] = [];
  for (const row of added) {
    const key = identity(row);
    if (!key || removed.has(key)) continue;
    const idx = next.findIndex((existing) => identity(existing) === key);
    if (idx >= 0) {
      next[idx] = row;
      continue;
    }
    if (next.length >= cap) {
      leftover.push(row);
      continue;
    }
    next.push(row);
  }
  return { next: next.slice(0, cap), leftover };
}

function emptyWalletLeftover(): WalletMergeLeftover {
  return { plans: [], doctors: [], drugs: [], notes: '' };
}

function applyWalletUnsyncedDetailed(
  cloud: ResearchWallet,
  delta: WalletUnsyncedDelta | null | undefined,
): { wallet: ResearchWallet; leftover: WalletMergeLeftover } {
  if (!delta || walletUnsyncedIsEmpty(delta)) {
    return { wallet: cloud, leftover: emptyWalletLeftover() };
  }
  const plans = overlayUnsyncedRows(cloud.plans, delta.plans, delta.planRemovals, planIdentity, MAX_PLANS);
  const doctors = overlayUnsyncedRows(
    cloud.doctors,
    delta.doctors,
    delta.doctorRemovals,
    (row) => row.npi,
    MAX_DOCTORS,
  );
  const drugs = overlayUnsyncedRows(
    cloud.drugs,
    delta.drugs,
    delta.drugRemovals,
    (row) => row.rxcui,
    MAX_DRUGS,
  );
  return {
    wallet: {
      ...cloud,
      plans: plans.next,
      doctors: doctors.next,
      drugs: drugs.next,
      notes: delta.notesTouched ? delta.notes || '' : cloud.notes,
      notesOwner: delta.notesTouched ? cloud.notesOwner : cloud.notesOwner,
      preferences: delta.preferencesTouched
        ? { ...cloud.preferences, ...delta.preferences }
        : cloud.preferences,
    },
    leftover: {
      plans: plans.leftover,
      doctors: doctors.leftover,
      drugs: drugs.leftover,
      notes: '',
    },
  };
}

/** Apply this account's unsynced edits on top of the cloud copy. */
export function applyWalletUnsynced(
  cloud: ResearchWallet,
  delta: WalletUnsyncedDelta | null | undefined,
): ResearchWallet {
  return applyWalletUnsyncedDetailed(cloud, delta).wallet;
}

function recordWalletUnsyncedDiff(
  accountId: string,
  prev: ResearchWallet,
  next: ResearchWallet,
): void {
  if (!isOpaqueAccountId(accountId)) return;
  const current = loadWalletUnsynced(accountId) ?? emptyWalletUnsynced();
  const nextPlanKeys = new Set(next.plans.map(planIdentity));
  for (const plan of prev.plans) {
    const key = planIdentity(plan);
    if (nextPlanKeys.has(key)) continue;
    current.planRemovals = Array.from(new Set([...current.planRemovals, key]));
    current.plans = current.plans.filter((row) => planIdentity(row) !== key);
  }
  for (const plan of next.plans) {
    const key = planIdentity(plan);
    const old = prev.plans.find((row) => planIdentity(row) === key);
    if (old && JSON.stringify(old) === JSON.stringify(plan)) continue;
    current.plans = [plan, ...current.plans.filter((row) => planIdentity(row) !== key)];
    current.planRemovals = current.planRemovals.filter((item) => item !== key);
  }
  const nextDoc = new Set(next.doctors.map((row) => row.npi));
  for (const doc of prev.doctors) {
    if (nextDoc.has(doc.npi)) continue;
    current.doctorRemovals = Array.from(new Set([...current.doctorRemovals, doc.npi]));
    current.doctors = current.doctors.filter((row) => row.npi !== doc.npi);
  }
  for (const doc of next.doctors) {
    const old = prev.doctors.find((row) => row.npi === doc.npi);
    if (old && JSON.stringify(old) === JSON.stringify(doc)) continue;
    current.doctors = [doc, ...current.doctors.filter((row) => row.npi !== doc.npi)];
    current.doctorRemovals = current.doctorRemovals.filter((item) => item !== doc.npi);
  }
  const nextDrug = new Set(next.drugs.map((row) => row.rxcui));
  for (const drug of prev.drugs) {
    if (nextDrug.has(drug.rxcui)) continue;
    current.drugRemovals = Array.from(new Set([...current.drugRemovals, drug.rxcui]));
    current.drugs = current.drugs.filter((row) => row.rxcui !== drug.rxcui);
  }
  for (const drug of next.drugs) {
    const old = prev.drugs.find((row) => row.rxcui === drug.rxcui);
    if (old && JSON.stringify(old) === JSON.stringify(drug)) continue;
    current.drugs = [drug, ...current.drugs.filter((row) => row.rxcui !== drug.rxcui)];
    current.drugRemovals = current.drugRemovals.filter((item) => item !== drug.rxcui);
  }
  if (prev.notes !== next.notes) {
    current.notesTouched = true;
    current.notes = next.notes;
  }
  if (JSON.stringify(prev.preferences || {}) !== JSON.stringify(next.preferences || {})) {
    current.preferencesTouched = true;
    current.preferences = next.preferences;
  }
  saveWalletUnsynced(accountId, current);
}

/** Keep both notes when guest and account differ. Guest is appended. */
export function appendGuestWalletNotes(accountNotes: string, guestNotes: string): string {
  return appendGuestWalletNotesWithOverflow(accountNotes, guestNotes).notes;
}

export function appendGuestWalletNotesWithOverflow(
  accountNotes: string,
  guestNotes: string,
): { notes: string; overflowNotes: string } {
  const account = accountNotes || '';
  const guest = guestNotes || '';
  if (!guest) return { notes: account, overflowNotes: '' };
  if (!account) {
    if (guest.length <= MAX_NOTES) return { notes: guest, overflowNotes: '' };
    return { notes: guest.slice(0, MAX_NOTES), overflowNotes: guest };
  }
  if (account === guest || account.includes(guest)) return { notes: account, overflowNotes: '' };
  const joined = `${account}\n${guest}`;
  if (joined.length <= MAX_NOTES) return { notes: joined, overflowNotes: '' };
  return { notes: joined.slice(0, MAX_NOTES), overflowNotes: guest };
}

function emptyWallet(): ResearchWallet {
  return {
    version: 1,
    updatedAt: nowIso(),
    plans: [],
    doctors: [],
    drugs: [],
    preferences: {},
    notes: '',
  };
}

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

function dispatchChange(): void {
  if (!isBrowser()) return;
  window.dispatchEvent(new CustomEvent(RESEARCH_WALLET_EVENT));
}

function normalizeWallet(raw: unknown): ResearchWallet {
  if (!raw || typeof raw !== 'object') return emptyWallet();
  const o = raw as Partial<ResearchWallet>;
  return {
    version: 1,
    updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : nowIso(),
    plans: Array.isArray(o.plans) ? o.plans.slice(0, MAX_PLANS) : [],
    doctors: Array.isArray(o.doctors) ? o.doctors.slice(0, MAX_DOCTORS) : [],
    drugs: Array.isArray(o.drugs) ? o.drugs.slice(0, MAX_DRUGS) : [],
    preferences:
      o.preferences && typeof o.preferences === 'object' ? o.preferences : {},
    notes: typeof o.notes === 'string' ? o.notes.slice(0, MAX_NOTES) : '',
    notesOwner: typeof o.notesOwner === 'string' ? o.notesOwner : undefined,
    owner: typeof o.owner === 'string' ? o.owner : undefined,
  };
}

export function loadResearchWallet(): ResearchWallet {
  if (!isBrowser()) return emptyWallet();
  try {
    const raw = readPartitionedItem(RESEARCH_WALLET_KEY);
    if (!raw) return emptyWallet();
    const wallet = normalizeWallet(JSON.parse(raw));
    if (staleAccountWrite(wallet.owner)) return emptyWallet();
    return wallet;
  } catch {
    return emptyWallet();
  }
}

export function saveResearchWallet(
  wallet: ResearchWallet,
  opts?: { preserveUpdatedAt?: boolean; skipUnsynced?: boolean },
): { ok: true } | { ok: false; error: string } {
  if (!isBrowser()) return { ok: false, error: 'Not in browser' };
  try {
    const incoming = normalizePlanOwner(wallet.owner);
    if (staleAccountWrite(incoming)) {
      return { ok: false, error: 'Account research is not writable on this tab.' };
    }
    // Blob-level guest labels are not stored. Items and notes keep their own owners.
    const owner = isOpaqueAccountId(incoming) ? incoming : undefined;
    if (staleAccountWrite(owner)) {
      return { ok: false, error: 'Account research is not writable on this tab.' };
    }
    const labelledItemsStale =
      wallet.plans.some((row) => staleAccountWrite(row.owner)) ||
      wallet.doctors.some((row) => staleAccountWrite(row.owner)) ||
      wallet.drugs.some((row) => staleAccountWrite(row.owner)) ||
      staleAccountWrite(wallet.notesOwner);
    if (labelledItemsStale) {
      return { ok: false, error: 'Account research is not writable on this tab.' };
    }
    const prev = loadResearchWallet();
    let next = normalizeWallet({
      ...wallet,
      updatedAt: opts?.preserveUpdatedAt && wallet.updatedAt ? wallet.updatedAt : nowIso(),
      owner,
    });
    const accountId = isOpaqueAccountId(owner) ? owner : activeAccountPartition();
    if (isOpaqueAccountId(accountId)) next = refillWalletFromOverflow(accountId, next);
    if (isOpaqueAccountId(accountId) && !opts?.skipUnsynced) {
      recordWalletUnsyncedDiff(accountId, prev, next);
    }
    writePartitionedItem(RESEARCH_WALLET_KEY, JSON.stringify(next));
    dispatchChange();
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not save wallet on this device' };
  }
}

export function clearResearchWalletLocal(): void {
  if (!isBrowser()) return;
  const accountId = activeAccountPartition();
  if (isOpaqueAccountId(accountId)) {
    replaceWalletOverflow(accountId, { plans: [], doctors: [], drugs: [], notes: '' });
    clearWalletUnsynced(accountId);
  }
  removePartitionedItem(RESEARCH_WALLET_KEY);
  dispatchChange();
}

/** Merge remote over local by updatedAt for lists (union by identity keys). */
export function mergeWallets(
  local: ResearchWallet,
  remote: ResearchWallet
): ResearchWallet {
  const planMap = new Map<string, WalletSavedPlan>();
  for (const p of [...remote.plans, ...local.plans]) {
    const key = `${p.planYear}:${p.planId}`;
    const prev = planMap.get(key);
    if (!prev || (p.savedAt || '') > (prev.savedAt || '')) planMap.set(key, p);
  }
  const docMap = new Map<string, WalletSavedDoctor>();
  for (const d of [...remote.doctors, ...local.doctors]) {
    const prev = docMap.get(d.npi);
    if (!prev || (d.savedAt || '') > (prev.savedAt || '')) docMap.set(d.npi, d);
  }
  const drugMap = new Map<string, WalletSavedDrug>();
  for (const d of [...remote.drugs, ...local.drugs]) {
    const prev = drugMap.get(d.rxcui);
    if (!prev || (d.savedAt || '') > (prev.savedAt || '')) drugMap.set(d.rxcui, d);
  }

  const remoteNewer = (remote.updatedAt || '') >= (local.updatedAt || '');
  return {
    version: 1,
    updatedAt: nowIso(),
    plans: [...planMap.values()]
      .sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1))
      .slice(0, MAX_PLANS),
    doctors: [...docMap.values()]
      .sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1))
      .slice(0, MAX_DOCTORS),
    drugs: [...drugMap.values()]
      .sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1))
      .slice(0, MAX_DRUGS),
    preferences: remoteNewer
      ? { ...local.preferences, ...remote.preferences }
      : { ...remote.preferences, ...local.preferences },
    notes: remoteNewer
      ? remote.notes || local.notes
      : local.notes || remote.notes,
    notesOwner: remoteNewer
      ? remote.notesOwner ?? local.notesOwner
      : local.notesOwner ?? remote.notesOwner,
    owner: local.owner ?? remote.owner,
  };
}

function takeOwned<T extends { owner?: string }>(
  rows: T[],
  accountId: string,
): { claimed: T[]; remain: T[] } {
  const claimed: T[] = [];
  const remain: T[] = [];
  for (const row of rows) {
    if (guestRowEligibleForAccountUpload({ owner: row.owner }, accountId)) {
      claimed.push({ ...row, owner: accountId });
    } else {
      remain.push(row);
    }
  }
  return { claimed, remain };
}

function emptyGuestWallet(updatedAt: string): ResearchWallet {
  return {
    version: 1,
    updatedAt,
    plans: [],
    doctors: [],
    drugs: [],
    preferences: {},
    notes: '',
  };
}

/**
 * Guest-key rows plus overflow parked for this account. Overflow is not
 * consumed here — the cloud merge decides what stays parked.
 */
export function collectGuestWalletForAccount(accountId: string): ResearchWallet | null {
  if (!isOpaqueAccountId(accountId)) return null;
  const fromKey = guestWalletForAccountUpload(accountId);
  const overflow = loadAccountOverflow(accountId);
  const overflowPlans = overflow.walletPlans as WalletSavedPlan[];
  const overflowDoctors = overflow.walletDoctors as WalletSavedDoctor[];
  const overflowDrugs = overflow.walletDrugs as WalletSavedDrug[];
  const hasOverflow =
    overflowPlans.length > 0 ||
    overflowDoctors.length > 0 ||
    overflowDrugs.length > 0 ||
    Boolean(overflow.walletNotes);
  if (!fromKey && !hasOverflow) return null;
  const key = fromKey ?? emptyGuestWallet(nowIso());
  return {
    ...key,
    plans: [...key.plans, ...overflowPlans],
    doctors: [...key.doctors, ...overflowDoctors],
    drugs: [...key.drugs, ...overflowDrugs],
    notes: joinWalletNotesUncut(key.notes || '', overflow.walletNotes),
  };
}

/** Keep the full guest/overflow notes for the merge to cap. Do not slice here. */
export function joinWalletNotesUncut(accountNotes: string, extraNotes: string): string {
  const account = accountNotes || '';
  const extra = extraNotes || '';
  if (!extra) return account;
  if (!account) return extra;
  if (account === extra || account.includes(extra)) return account;
  return `${account}\n${extra}`;
}

/** Fold guest-key and overflow wallet rows into the cloud copy. */
export function mergeSignedInWalletFromGuest(
  accountId: string,
  cloudPayload: unknown,
): {
  wallet: ResearchWallet;
  leftover: WalletMergeLeftover;
  hasRows: boolean;
  hadCloud: boolean;
} {
  const cloud =
    cloudPayload && typeof cloudPayload === 'object'
      ? normalizeWallet(cloudPayload)
      : null;
  const unsyncedDelta = loadWalletUnsynced(accountId);
  const unsyncedApplied = applyWalletUnsyncedDetailed(cloud ?? emptyWallet(), unsyncedDelta);
  const guestRaw = collectGuestWalletForAccount(accountId);
  const parkedNotes = guestRaw?.notes || '';
  const guest = guestRaw
    ? {
        ...guestRaw,
        plans: guestRaw.plans.filter(
          (row) => !unsyncedDelta?.planRemovals.includes(planIdentity(row)),
        ),
        doctors: guestRaw.doctors.filter(
          (row) => !unsyncedDelta?.doctorRemovals.includes(row.npi),
        ),
        drugs: guestRaw.drugs.filter(
          (row) => !unsyncedDelta?.drugRemovals.includes(row.rxcui),
        ),
        // A later typed edit is last-write. Parked notes stay in leftover
        // until they fit in full.
        notes: unsyncedDelta?.notesTouched ? '' : guestRaw.notes,
      }
    : null;
  const fitted = fitGuestWalletIntoAccount(
    unsyncedApplied.wallet,
    guest ?? emptyGuestWallet(unsyncedApplied.wallet.updatedAt),
    accountId,
  );
  let wallet = fitted.wallet;
  let leftoverNotes = fitted.leftover.notes;
  if (unsyncedDelta?.notesTouched && parkedNotes) {
    const roomMerge = appendGuestWalletNotesWithOverflow(wallet.notes, parkedNotes);
    if (!roomMerge.overflowNotes) {
      wallet = { ...wallet, notes: roomMerge.notes };
      leftoverNotes = '';
    } else {
      leftoverNotes = parkedNotes;
    }
  }
  const leftover: WalletMergeLeftover = {
    plans: [...unsyncedApplied.leftover.plans, ...fitted.leftover.plans],
    doctors: [...unsyncedApplied.leftover.doctors, ...fitted.leftover.doctors],
    drugs: [...unsyncedApplied.leftover.drugs, ...fitted.leftover.drugs],
    notes: leftoverNotes,
  };
  const hasRows = Boolean(
    wallet.plans.length || wallet.doctors.length || wallet.drugs.length || wallet.notes,
  );
  return { wallet, leftover, hasRows, hadCloud: Boolean(cloud) };
}

/** After the cloud write succeeds, park leftovers and strip guest-key rows. */
export function finalizeWalletGuestClaim(
  accountId: string,
  leftover: WalletMergeLeftover,
): void {
  const fitted = loadResearchWallet();
  const fittedPlan = new Set(fitted.plans.map(planIdentity));
  const fittedDoc = new Set(fitted.doctors.map((row) => row.npi));
  const fittedDrug = new Set(fitted.drugs.map((row) => row.rxcui));
  replaceWalletOverflow(accountId, {
    plans: leftover.plans.filter((row) => !fittedPlan.has(planIdentity(row))),
    doctors: leftover.doctors.filter((row) => !fittedDoc.has(row.npi)),
    drugs: leftover.drugs.filter((row) => !fittedDrug.has(row.rxcui)),
    notes: leftover.notes,
  });
  stripClaimedGuestWallet(accountId);
}

/** Guest-labelled wallet items and notes on the shared device key. Unlabelled stay put. */
export function guestWalletForAccountUpload(accountId: string): ResearchWallet | null {
  if (!isBrowser()) return null;
  try {
    const raw = readGuestItem(RESEARCH_WALLET_KEY);
    if (!raw) return null;
    const wallet = normalizeWallet(JSON.parse(raw));
    const plans = wallet.plans.filter((row) =>
      guestRowEligibleForAccountUpload({ owner: row.owner }, accountId),
    );
    const doctors = wallet.doctors.filter((row) =>
      guestRowEligibleForAccountUpload({ owner: row.owner }, accountId),
    );
    const drugs = wallet.drugs.filter((row) =>
      guestRowEligibleForAccountUpload({ owner: row.owner }, accountId),
    );
    const notesEligible = guestRowEligibleForAccountUpload(
      { owner: wallet.notesOwner },
      accountId,
    );
    if (!plans.length && !doctors.length && !drugs.length && !notesEligible) return null;
    return {
      version: 1,
      updatedAt: wallet.updatedAt,
      plans,
      doctors,
      drugs,
      preferences: {},
      notes: notesEligible ? wallet.notes : '',
      notesOwner: notesEligible ? wallet.notesOwner : undefined,
    };
  } catch {
    return null;
  }
}

export function takeFitting<T>(
  existing: T[],
  claimed: T[],
  identity: (row: T) => string,
  cap: number,
): { next: T[]; leftover: T[] } {
  const next = [...existing];
  const seen = new Set(existing.map(identity));
  const leftover: T[] = [];
  for (const row of claimed) {
    const key = identity(row);
    if (seen.has(key)) continue;
    if (next.length >= cap) {
      leftover.push(row);
      continue;
    }
    seen.add(key);
    next.push(row);
  }
  return { next, leftover };
}

function refillWalletFromOverflow(accountId: string, wallet: ResearchWallet): ResearchWallet {
  const plans = takeFitting(
    wallet.plans,
    pullOverflowRows<WalletSavedPlan>(
      accountId,
      'walletPlans',
      MAX_PLANS - wallet.plans.length,
      (row) => `${row.planYear}:${row.planId}`,
      new Set(wallet.plans.map((p) => `${p.planYear}:${p.planId}`)),
    ),
    (p) => `${p.planYear}:${p.planId}`,
    MAX_PLANS,
  );
  const doctors = takeFitting(
    wallet.doctors,
    pullOverflowRows<WalletSavedDoctor>(
      accountId,
      'walletDoctors',
      MAX_DOCTORS - wallet.doctors.length,
      (row) => row.npi,
      new Set(wallet.doctors.map((d) => d.npi)),
    ),
    (d) => d.npi,
    MAX_DOCTORS,
  );
  const drugs = takeFitting(
    wallet.drugs,
    pullOverflowRows<WalletSavedDrug>(
      accountId,
      'walletDrugs',
      MAX_DRUGS - wallet.drugs.length,
      (row) => row.rxcui,
      new Set(wallet.drugs.map((d) => d.rxcui)),
    ),
    (d) => d.rxcui,
    MAX_DRUGS,
  );
  return {
    ...wallet,
    plans: plans.next,
    doctors: doctors.next,
    drugs: drugs.next,
  };
}

/** Keep existing account rows first. Overflow extras and cut guest notes. */
export function fitGuestWalletIntoAccount(
  account: ResearchWallet,
  guest: ResearchWallet,
  accountId: string,
): {
  wallet: ResearchWallet;
  leftover: {
    plans: WalletSavedPlan[];
    doctors: WalletSavedDoctor[];
    drugs: WalletSavedDrug[];
    notes: string;
  };
} {
  const plans = takeFitting(
    account.plans,
    guest.plans.map((row) => ({ ...row, owner: accountId })),
    (p) => `${p.planYear}:${p.planId}`,
    MAX_PLANS,
  );
  const doctors = takeFitting(
    account.doctors,
    guest.doctors.map((row) => ({ ...row, owner: accountId })),
    (d) => d.npi,
    MAX_DOCTORS,
  );
  const drugs = takeFitting(
    account.drugs,
    guest.drugs.map((row) => ({ ...row, owner: accountId })),
    (d) => d.rxcui,
    MAX_DRUGS,
  );
  const notesMerge = appendGuestWalletNotesWithOverflow(account.notes || '', guest.notes || '');
  return {
    wallet: {
      version: 1,
      updatedAt: account.updatedAt || guest.updatedAt || nowIso(),
      plans: plans.next,
      doctors: doctors.next,
      drugs: drugs.next,
      preferences: account.preferences,
      notes: notesMerge.notes,
      notesOwner: notesMerge.notes ? (account.notesOwner ?? accountId) : account.notesOwner,
      owner: isOpaqueAccountId(account.owner) ? account.owner : accountId,
    },
    leftover: {
      plans: plans.leftover,
      doctors: doctors.leftover,
      drugs: drugs.leftover,
      notes: notesMerge.overflowNotes,
    },
  };
}

/** Relabel imported guest wallet items as this account and move them into its partition. */
export function claimImportedGuestWallet(accountId: string): void {
  if (!isBrowser() || !isOpaqueAccountId(accountId)) return;
  try {
    const raw = readGuestItem(RESEARCH_WALLET_KEY);
    if (!raw) return;
    const wallet = normalizeWallet(JSON.parse(raw));
    const plans = takeOwned(wallet.plans, accountId);
    const doctors = takeOwned(wallet.doctors, accountId);
    const drugs = takeOwned(wallet.drugs, accountId);
    const notesEligible = guestRowEligibleForAccountUpload(
      { owner: wallet.notesOwner },
      accountId,
    );
    if (
      !plans.claimed.length &&
      !doctors.claimed.length &&
      !drugs.claimed.length &&
      !notesEligible
    ) {
      return;
    }

    const local = loadResearchWallet();
    const fitted = fitGuestWalletIntoAccount(
      local,
      {
        version: 1,
        updatedAt: wallet.updatedAt,
        plans: plans.claimed,
        doctors: doctors.claimed,
        drugs: drugs.claimed,
        preferences: {},
        notes: notesEligible ? wallet.notes : '',
      },
      accountId,
    );
    const saved = saveResearchWallet(
      {
        ...fitted.wallet,
        updatedAt: local.updatedAt || wallet.updatedAt,
      },
      { preserveUpdatedAt: true, skipUnsynced: true },
    );
    if (!saved.ok) return;
    const confirmed = loadResearchWallet();
    recordWalletUnsyncedDiff(
      accountId,
      {
        ...local,
        notes: confirmed.notes,
        notesOwner: confirmed.notesOwner,
        preferences: confirmed.preferences,
      },
      confirmed,
    );
    const confirmedPlans = new Set(confirmed.plans.map(planIdentity));
    const confirmedDocs = new Set(confirmed.doctors.map((row) => row.npi));
    const confirmedDrugs = new Set(confirmed.drugs.map((row) => row.rxcui));
    const leftoverPlans = [
      ...fitted.leftover.plans,
      ...plans.claimed.filter((row) => !confirmedPlans.has(planIdentity(row))),
    ];
    const leftoverDoctors = [
      ...fitted.leftover.doctors,
      ...doctors.claimed.filter((row) => !confirmedDocs.has(row.npi)),
    ];
    const leftoverDrugs = [
      ...fitted.leftover.drugs,
      ...drugs.claimed.filter((row) => !confirmedDrugs.has(row.rxcui)),
    ];
    if (
      leftoverPlans.length > 0 ||
      leftoverDoctors.length > 0 ||
      leftoverDrugs.length > 0 ||
      fitted.leftover.notes
    ) {
      pushAccountOverflow(accountId, {
        walletPlans: leftoverPlans,
        walletDoctors: leftoverDoctors,
        walletDrugs: leftoverDrugs,
        walletNotes: fitted.leftover.notes || undefined,
      });
    }
    if (notesEligible && wallet.notes) {
      pushAccountOverflow(accountId, { walletNotes: wallet.notes });
    }
    stripClaimedGuestWallet(accountId);
  } catch {
    /* guest wallet stays on the device */
  }
}

/** Remove claimed guest-key rows after a confirmed account copy exists. */
export function stripClaimedGuestWallet(accountId: string): void {
  if (!isBrowser() || !isOpaqueAccountId(accountId)) return;
  try {
    const raw = readGuestItem(RESEARCH_WALLET_KEY);
    if (!raw) return;
    const wallet = normalizeWallet(JSON.parse(raw));
    const plans = takeOwned(wallet.plans, accountId);
    const doctors = takeOwned(wallet.doctors, accountId);
    const drugs = takeOwned(wallet.drugs, accountId);
    const notesEligible = guestRowEligibleForAccountUpload(
      { owner: wallet.notesOwner },
      accountId,
    );
    if (
      !plans.claimed.length &&
      !doctors.claimed.length &&
      !drugs.claimed.length &&
      !notesEligible
    ) {
      return;
    }
    const remain: ResearchWallet = {
      ...wallet,
      updatedAt: wallet.updatedAt,
      plans: plans.remain,
      doctors: doctors.remain,
      drugs: drugs.remain,
      notes: notesEligible ? '' : wallet.notes,
      notesOwner: notesEligible ? undefined : wallet.notesOwner,
    };
    const remainEmpty =
      remain.plans.length === 0 &&
      remain.doctors.length === 0 &&
      remain.drugs.length === 0 &&
      !remain.notes;
    if (remainEmpty) removeGuestItem(RESEARCH_WALLET_KEY);
    else writeGuestItem(RESEARCH_WALLET_KEY, JSON.stringify(remain));
  } catch {
    /* guest wallet stays on the device */
  }
}

export function walletCannotFitPlan(
  wallet: ResearchWallet,
  plan: Pick<WalletSavedPlan, 'planId' | 'planYear'>,
): boolean {
  if (wallet.plans.some((row) => row.planId === plan.planId && row.planYear === plan.planYear)) {
    return false;
  }
  return wallet.plans.length >= MAX_PLANS;
}

export function walletHasPlan(
  wallet: ResearchWallet,
  plan: Pick<WalletSavedPlan, 'planId' | 'planYear'>,
): boolean {
  return wallet.plans.some((row) => row.planId === plan.planId && row.planYear === plan.planYear);
}

export function explorerSessionCannotFit(
  wallet: ResearchWallet,
  input: {
    doctors?: Array<{ npi: string }>;
    drugs?: Array<{ rxcui: string }>;
  },
): boolean {
  const seenDoc = new Set(wallet.doctors.map((row) => row.npi));
  let doctorCount = wallet.doctors.length;
  for (const doc of input.doctors ?? []) {
    const npi = doc.npi.replace(/\D/g, '');
    if (!npi || npi.length !== 10 || seenDoc.has(npi)) continue;
    if (doctorCount >= MAX_DOCTORS) return true;
    seenDoc.add(npi);
    doctorCount += 1;
  }
  const seenDrug = new Set(wallet.drugs.map((row) => row.rxcui));
  let drugCount = wallet.drugs.length;
  for (const drug of input.drugs ?? []) {
    const rxcui = drug.rxcui.replace(/\D/g, '');
    if (!rxcui || seenDrug.has(rxcui)) continue;
    if (drugCount >= MAX_DRUGS) return true;
    seenDrug.add(rxcui);
    drugCount += 1;
  }
  return false;
}

export function walletHasExplorerSessionItems(
  wallet: ResearchWallet,
  input: {
    doctors?: Array<{ npi: string }>;
    drugs?: Array<{ rxcui: string }>;
  },
): boolean {
  for (const doc of input.doctors ?? []) {
    const npi = doc.npi.replace(/\D/g, '');
    if (!npi || npi.length !== 10) continue;
    if (!wallet.doctors.some((row) => row.npi === npi)) return false;
  }
  for (const drug of input.drugs ?? []) {
    const rxcui = drug.rxcui.replace(/\D/g, '');
    if (!rxcui) continue;
    if (!wallet.drugs.some((row) => row.rxcui === rxcui)) return false;
  }
  return true;
}

export function walletPlanWouldExceedCap(
  plan: Pick<WalletSavedPlan, 'planId' | 'planYear'>,
): boolean {
  return walletCannotFitPlan(loadResearchWallet(), plan);
}

export function upsertWalletPlan(
  plan: Omit<WalletSavedPlan, 'id' | 'savedAt'> & { id?: string; savedAt?: string }
): ResearchWallet {
  const w = loadResearchWallet();
  const existing = w.plans.find(
    (p) => p.planId === plan.planId && p.planYear === plan.planYear
  );
  if (!existing && w.plans.length >= MAX_PLANS) return w;
  const row: WalletSavedPlan = {
    id: plan.id || existing?.id || newId(),
    planId: plan.planId,
    planYear: plan.planYear,
    name: plan.name,
    issuerName: plan.issuerName,
    metalLevel: plan.metalLevel,
    planType: plan.planType,
    premiumMonthly: plan.premiumMonthly,
    xrayPath: plan.xrayPath,
    zip: plan.zip,
    source: plan.source || 'plan_explorer',
    notes: plan.notes,
    savedAt: plan.savedAt || nowIso(),
    owner: existing ? existing.owner : (plan.owner ?? ownerForNewPlan()),
  };
  const rest = w.plans.filter(
    (p) => !(p.planId === row.planId && p.planYear === row.planYear)
  );
  const next = { ...w, plans: [row, ...rest].slice(0, MAX_PLANS) };
  saveResearchWallet(next);
  return next;
}

export function removeWalletPlan(id: string): ResearchWallet {
  const w = loadResearchWallet();
  const next = { ...w, plans: w.plans.filter((p) => p.id !== id) };
  saveResearchWallet(next);
  return next;
}

export function upsertWalletDoctor(
  doc: Omit<WalletSavedDoctor, 'id' | 'savedAt'> & { id?: string; savedAt?: string }
): ResearchWallet {
  const w = loadResearchWallet();
  const npi = doc.npi.replace(/\D/g, '');
  const existing = w.doctors.find((d) => d.npi === npi);
  const row: WalletSavedDoctor = {
    id: doc.id || existing?.id || newId(),
    npi,
    name: doc.name,
    specialty: doc.specialty,
    marketZip: doc.marketZip,
    savedAt: doc.savedAt || nowIso(),
    owner: existing ? existing.owner : (doc.owner ?? ownerForNewPlan()),
  };
  if (row.npi.length !== 10) return w;
  if (!existing && w.doctors.length >= MAX_DOCTORS) return w;
  const rest = w.doctors.filter((d) => d.npi !== row.npi);
  const next = { ...w, doctors: [row, ...rest].slice(0, MAX_DOCTORS) };
  saveResearchWallet(next);
  return next;
}

export function removeWalletDoctor(id: string): ResearchWallet {
  const w = loadResearchWallet();
  const next = { ...w, doctors: w.doctors.filter((d) => d.id !== id) };
  saveResearchWallet(next);
  return next;
}

export function upsertWalletDrug(
  drug: Omit<WalletSavedDrug, 'id' | 'savedAt'> & { id?: string; savedAt?: string }
): ResearchWallet {
  const w = loadResearchWallet();
  const rxcui = drug.rxcui.replace(/\D/g, '');
  const existing = w.drugs.find((d) => d.rxcui === rxcui);
  const row: WalletSavedDrug = {
    id: drug.id || existing?.id || newId(),
    rxcui,
    name: drug.name,
    strength: drug.strength,
    savedAt: drug.savedAt || nowIso(),
    owner: existing ? existing.owner : (drug.owner ?? ownerForNewPlan()),
  };
  if (!row.rxcui) return w;
  if (!existing && w.drugs.length >= MAX_DRUGS) return w;
  const rest = w.drugs.filter((d) => d.rxcui !== row.rxcui);
  const next = { ...w, drugs: [row, ...rest].slice(0, MAX_DRUGS) };
  saveResearchWallet(next);
  return next;
}

export function removeWalletDrug(id: string): ResearchWallet {
  const w = loadResearchWallet();
  const next = { ...w, drugs: w.drugs.filter((d) => d.id !== id) };
  saveResearchWallet(next);
  return next;
}

export function updateWalletPreferences(
  prefs: Partial<WalletPreferences>
): ResearchWallet {
  const w = loadResearchWallet();
  const next = {
    ...w,
    preferences: { ...w.preferences, ...prefs },
  };
  saveResearchWallet(next);
  return next;
}

export function updateWalletNotes(notes: string): ResearchWallet {
  const w = loadResearchWallet();
  const creatingNotes = !w.notes && !w.notesOwner;
  const next = {
    ...w,
    notes: notes.slice(0, MAX_NOTES),
    notesOwner: creatingNotes ? ownerForNewPlan() : w.notesOwner,
  };
  saveResearchWallet(next);
  return next;
}

/** Snapshot Explorer session into wallet (doctors, drugs, market, scenario). */
export function saveExplorerSessionToWallet(input: {
  zip?: string | null;
  year?: number | null;
  scenario?: string | null;
  countyPath?: string | null;
  doctors?: Array<{
    npi: string;
    name: string;
    specialty?: string | null;
  }>;
  drugs?: Array<{ rxcui: string; name: string; strength?: string | null }>;
  customCare?: WalletPreferences['customCare'];
}): ResearchWallet {
  const current = loadResearchWallet();
  if (explorerSessionCannotFit(current, input)) return current;
  let w = current;
  w = {
    ...w,
    preferences: {
      ...w.preferences,
      zip: input.zip ?? w.preferences.zip,
      year: input.year ?? w.preferences.year,
      scenario: input.scenario ?? w.preferences.scenario,
      countyPath: input.countyPath ?? w.preferences.countyPath,
      customCare: input.customCare ?? w.preferences.customCare,
    },
  };
  saveResearchWallet(w);

  for (const d of input.doctors ?? []) {
    upsertWalletDoctor({
      npi: d.npi,
      name: d.name,
      specialty: d.specialty,
      marketZip: input.zip,
    });
  }
  for (const d of input.drugs ?? []) {
    upsertWalletDrug({
      rxcui: d.rxcui,
      name: d.name,
      strength: d.strength,
    });
  }
  return loadResearchWallet();
}

export function walletExplorerRestoreHref(wallet?: ResearchWallet): string {
  const w = wallet ?? loadResearchWallet();
  const params = new URLSearchParams();
  params.set('restore', 'wallet');
  if (w.preferences.zip) params.set('zip', w.preferences.zip);
  if (w.preferences.year) params.set('year', String(w.preferences.year));
  if (w.preferences.scenario && w.preferences.scenario !== 'none') {
    params.set('scenario', w.preferences.scenario);
  }
  return `/tools/aca-plan-explorer?${params.toString()}`;
}

export function walletSummary(wallet: ResearchWallet): string {
  const parts = [
    wallet.plans.length ? `${wallet.plans.length} plan(s)` : null,
    wallet.doctors.length ? `${wallet.doctors.length} doctor(s)` : null,
    wallet.drugs.length ? `${wallet.drugs.length} Rx` : null,
    wallet.preferences.zip ? `ZIP ${wallet.preferences.zip}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Empty research wallet';
}
