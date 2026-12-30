/**
 * Phase 11 — Research wallet (coverage shortlists for cross-device continuity).
 * Guest: localStorage. Signed-in: optional cloud JSON blob (Supabase).
 * Not a claims portal; not sold as leads.
 */

import { newId, nowIso } from '@/lib/my-insurance/plan-types';
import {
  activeAccountPartition,
  isOpaqueAccountId,
  readGuestItem,
  readPartitionedItem,
  removeGuestItem,
  removePartitionedItem,
  writeGuestItem,
  writePartitionedItem,
} from '@/lib/my-insurance/device-partition';
import { normalizePlanOwner, ownerForNewPlan, staleAccountWrite } from '@/lib/my-insurance/plan-owner';
import { guestRowEligibleForAccountUpload } from '@/lib/my-insurance/local-merge';
import {
  loadAccountOverflow,
  pullOverflowNotes,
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
  opts?: { preserveUpdatedAt?: boolean },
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
    let next = normalizeWallet({
      ...wallet,
      updatedAt: opts?.preserveUpdatedAt && wallet.updatedAt ? wallet.updatedAt : nowIso(),
      owner,
    });
    const accountId = isOpaqueAccountId(owner) ? owner : activeAccountPartition();
    if (isOpaqueAccountId(accountId)) next = refillWalletFromOverflow(accountId, next);
    writePartitionedItem(RESEARCH_WALLET_KEY, JSON.stringify(next));
    dispatchChange();
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not save wallet on this device' };
  }
}

export function clearResearchWalletLocal(): void {
  if (!isBrowser()) return;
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
    notes: appendGuestWalletNotes(key.notes || '', overflow.walletNotes),
  };
}

export type WalletMergeLeftover = {
  plans: WalletSavedPlan[];
  doctors: WalletSavedDoctor[];
  drugs: WalletSavedDrug[];
  notes: string;
};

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
  const local = loadResearchWallet();
  const guest = collectGuestWalletForAccount(accountId);
  const fitted = fitGuestWalletIntoAccount(
    cloud ?? local,
    guest ?? emptyGuestWallet((cloud ?? local).updatedAt),
    accountId,
  );
  const hasRows = Boolean(
    fitted.wallet.plans.length ||
      fitted.wallet.doctors.length ||
      fitted.wallet.drugs.length ||
      fitted.wallet.notes,
  );
  return { ...fitted, hasRows, hadCloud: Boolean(cloud) };
}

/** After the cloud write succeeds, park leftovers and strip guest-key rows. */
export function finalizeWalletGuestClaim(
  accountId: string,
  leftover: WalletMergeLeftover,
): void {
  replaceWalletOverflow(accountId, leftover);
  claimImportedGuestWallet(accountId);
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
  const room = MAX_NOTES - (wallet.notes || '').length;
  const extraNotes = room > 0 ? pullOverflowNotes(accountId, room) : '';
  const notes = extraNotes
    ? appendGuestWalletNotesWithOverflow(wallet.notes, extraNotes).notes
    : wallet.notes;
  return {
    ...wallet,
    plans: plans.next,
    doctors: doctors.next,
    drugs: drugs.next,
    notes,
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
      { preserveUpdatedAt: true },
    );
    if (!saved.ok) return;

    // Park every claimed guest row in A overflow so a later cloud merge
    // can fold them in. Local may already hold a copy; overflow is the
    // source the panel uses instead of appending stale local notes.
    pushAccountOverflow(accountId, {
      walletPlans: plans.claimed,
      walletDoctors: doctors.claimed,
      walletDrugs: drugs.claimed,
      walletNotes: notesEligible ? wallet.notes : fitted.leftover.notes || undefined,
    });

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

export function upsertWalletPlan(
  plan: Omit<WalletSavedPlan, 'id' | 'savedAt'> & { id?: string; savedAt?: string }
): ResearchWallet {
  const w = loadResearchWallet();
  const existing = w.plans.find(
    (p) => p.planId === plan.planId && p.planYear === plan.planYear
  );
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
  let w = loadResearchWallet();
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
