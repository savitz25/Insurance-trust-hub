/**
 * Guest-first My Insurance persistence (localStorage).
 * Storage key: ith:my-insurance:v1 (Phase D multi-plan; migrate in normalizeState)
 * Compare tray stays global: ith-my-insurance-compare-tray-v1
 * SSR-safe: all reads return empty on server.
 */

import {
  type CoveragePlan,
  type MyInsuranceState,
  type ProtectFocus,
  type ProviderResearchStatus,
  type SavedProvider,
  type ToolSnapshot,
  newId,
  nowIso,
} from '@/lib/my-insurance/plan-types';
import {
  GUEST_SAVED_PROVIDERS_KEY,
  MY_INSURANCE_STORE_KEY,
  MY_INSURANCE_STORE_KEY_LEGACY,
} from '@/lib/my-insurance/constants';
import type { GuestSavedProvider } from '@/lib/my-insurance/types';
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
  pullOverflowRows,
  pushAccountOverflow,
} from '@/lib/my-insurance/account-overflow';
import {
  importAttemptCompleted,
  markImportAttemptCompleted,
  markProviderUnsaved,
} from '@/lib/my-insurance/guest-import-plan';
import {
  gateShortlistAdd,
  getShortlisted,
  providersOnPlan,
  SHORTLIST_CAP,
} from '@/lib/my-insurance/shortlist-rules';
import { isInsurerSaveKey, savedProfilePath } from '@/lib/my-insurance/saved-keys';

export const MAX_SAVED_PROVIDERS = 80;
const MAX_PLANS = 25;
const SNAPSHOT_DEVICE_CAP = 12;

export function calculatorImportFingerprint(
  accountId: string,
  snap: Pick<ToolSnapshot, 'id' | 'toolId' | 'title'>,
): string {
  return `${accountId}:calc:${snap.id}`;
}

function emptyState(): MyInsuranceState {
  return {
    version: 2,
    activePlanId: null,
    plans: [],
    savedProviders: [],
  };
}

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

const VALID_STATUSES: ProviderResearchStatus[] = [
  'researching',
  'shortlisted',
  'reached_out',
  'done',
];

function normalizeProvider(p: SavedProvider): SavedProvider {
  const savedAt = p.savedAt || p.createdAt || nowIso();
  const status = VALID_STATUSES.includes(p.status) ? p.status : 'shortlisted';
  return {
    ...p,
    providerSlug: String(p.providerSlug || ''),
    providerName: String(p.providerName || p.providerSlug || 'Provider'),
    profilePath: isInsurerSaveKey(p.providerSlug)
      ? savedProfilePath(p.providerSlug)
      : p.profilePath || savedProfilePath(p.providerSlug),
    savedAt,
    updatedAt: p.updatedAt || savedAt,
    status,
  };
}

/**
 * Phase D migration:
 * - Accept version 1 or 2
 * - Backfill planId on providers from plan.savedProviderIds
 * - Ensure activePlanId points at a non-archived plan when any exist
 */
function normalizeState(raw: unknown): MyInsuranceState | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as MyInsuranceState;
  if (parsed.version !== 1 && parsed.version !== 2) return null;
  if (!Array.isArray(parsed.plans)) return null;

  let plans: CoveragePlan[] = (Array.isArray(parsed.plans) ? parsed.plans : [])
    .filter((p) => p && typeof p.id === 'string')
    .map((p) => ({
      ...p,
      label: String(p.label || 'My coverage research'),
      protectFocus: Array.isArray(p.protectFocus) ? p.protectFocus : [],
      status: p.status === 'archived' ? ('archived' as const) : ('active' as const),
      createdAt: p.createdAt || nowIso(),
      updatedAt: p.updatedAt || p.createdAt || nowIso(),
      savedProviderIds: Array.isArray(p.savedProviderIds) ? p.savedProviderIds : [],
      toolSnapshots: Array.isArray(p.toolSnapshots) ? p.toolSnapshots : [],
      owner: typeof p.owner === 'string' ? p.owner : undefined,
    }))
    .slice(0, MAX_PLANS);

  let savedProviders = (Array.isArray(parsed.savedProviders) ? parsed.savedProviders : [])
    .map(normalizeProvider)
    .filter((p) => p.providerSlug);

  // Backfill planId from membership lists
  const idToPlan = new Map<string, string>();
  for (const plan of plans) {
    for (const pid of plan.savedProviderIds) {
      idToPlan.set(pid, plan.id);
    }
  }
  const fallbackPlanId =
    parsed.activePlanId && plans.some((p) => p.id === parsed.activePlanId)
      ? parsed.activePlanId
      : listNonArchived(plans)[0]?.id ?? plans[0]?.id ?? null;

  savedProviders = savedProviders.map((p) => {
    if (p.planId && plans.some((pl) => pl.id === p.planId)) return p;
    const fromList = idToPlan.get(p.id);
    if (fromList) return { ...p, planId: fromList };
    if (fallbackPlanId) return { ...p, planId: fallbackPlanId };
    return p;
  });

  // Ensure plan.savedProviderIds includes providers with matching planId
  plans = plans.map((plan) => {
    const fromField = savedProviders
      .filter((p) => p.planId === plan.id)
      .map((p) => p.id);
    const merged = Array.from(new Set([...plan.savedProviderIds, ...fromField]));
    return { ...plan, savedProviderIds: merged };
  });

  let activePlanId = parsed.activePlanId ?? null;
  if (activePlanId) {
    const hit = plans.find((p) => p.id === activePlanId);
    if (!hit || hit.status === 'archived') {
      activePlanId = listNonArchived(plans)[0]?.id ?? null;
    }
  } else {
    activePlanId = listNonArchived(plans)[0]?.id ?? null;
  }

  return {
    version: 2,
    activePlanId,
    plans,
    savedProviders: savedProviders.slice(0, MAX_SAVED_PROVIDERS),
    owner: typeof parsed.owner === 'string' ? parsed.owner : undefined,
  };
}

/** Overflow agencies must return with an id and a plan. */
export function attachOverflowProvider(
  row: SavedProvider,
  state: MyInsuranceState,
): SavedProvider {
  const plan =
    (row.planId ? state.plans.find((p) => p.id === row.planId) : null) ??
    state.plans.find((p) => p.id === state.activePlanId) ??
    state.plans[0] ??
    null;
  const normalized = normalizeProvider({
    ...row,
    id: row.id || newId(),
    planId: row.planId || plan?.id || null,
  });
  if (plan && !plan.savedProviderIds.includes(normalized.id)) {
    plan.savedProviderIds = [normalized.id, ...plan.savedProviderIds];
  }
  return normalized;
}

function listNonArchived(plans: CoveragePlan[]): CoveragePlan[] {
  return plans
    .filter((p) => p.status !== 'archived')
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

function dispatchChange(): void {
  if (!isBrowser()) return;
  window.dispatchEvent(new CustomEvent('ith-my-insurance-store'));
}

function syncLegacyShortlist(state: MyInsuranceState): void {
  if (!isBrowser()) return;
  const legacy: GuestSavedProvider[] = state.savedProviders
    .slice()
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
    .map((p) => ({
      providerSlug: p.providerSlug,
      providerName: p.providerName,
      savedAt: p.savedAt,
      owner: p.owner,
    }));
  writePartitionedItem(
    GUEST_SAVED_PROVIDERS_KEY,
    JSON.stringify(legacy.slice(0, MAX_SAVED_PROVIDERS))
  );
}

/** Last save error for UI (cleared on success). */
let lastSaveError: string | null = null;

export function getLastSaveError(): string | null {
  return lastSaveError;
}

function noteSaveResult(result: { ok: true } | { ok: false; error: string }): void {
  lastSaveError = result.ok ? null : result.error;
}

/** Spec name: loadState */
export function loadState(): MyInsuranceState {
  if (!isBrowser()) return emptyState();
  try {
    const raw =
      readPartitionedItem(MY_INSURANCE_STORE_KEY) ||
      (activeAccountPartition() ? null : readGuestItem(MY_INSURANCE_STORE_KEY_LEGACY));
    if (!raw) {
      if (activeAccountPartition()) return emptyState();
      return migrateFromLegacyGuestProviders();
    }
    const parsed = normalizeState(JSON.parse(raw));
    if (!parsed) {
      if (activeAccountPartition()) return emptyState();
      return migrateFromLegacyGuestProviders();
    }
    if (staleAccountWrite(parsed.owner)) return emptyState();
    // Promote legacy key → canonical on the guest partition only
    if (!activeAccountPartition() && !readPartitionedItem(MY_INSURANCE_STORE_KEY)) {
      saveState(parsed);
    }
    return parsed;
  } catch {
    return emptyState();
  }
}

/** Spec name: saveState — fails soft on quota/private mode (no throw). */
export function saveState(state: MyInsuranceState): { ok: true } | { ok: false; error: string } {
  if (!isBrowser()) return { ok: false, error: 'Not available on server' };
  const incoming = normalizePlanOwner(state.owner);
  if (staleAccountWrite(incoming)) {
    return { ok: false, error: 'Account research is not writable on this tab.' };
  }
  // Blob-level guest labels are not stored. Each row keeps its own owner.
  const owner = isOpaqueAccountId(incoming) ? incoming : undefined;
  if (staleAccountWrite(owner)) {
    return { ok: false, error: 'Account research is not writable on this tab.' };
  }
  let savedProviders = state.savedProviders
    .map(normalizeProvider)
    .filter((p) => p.providerSlug);
  const accountId = owner ?? activeAccountPartition();
  if (isOpaqueAccountId(accountId) && savedProviders.length > MAX_SAVED_PROVIDERS) {
    pushAccountOverflow(accountId, { providers: savedProviders.slice(MAX_SAVED_PROVIDERS) });
    savedProviders = savedProviders.slice(0, MAX_SAVED_PROVIDERS);
  } else if (isOpaqueAccountId(accountId) && savedProviders.length < MAX_SAVED_PROVIDERS) {
    const extraProviders = pullOverflowRows<SavedProvider>(
      accountId,
      'providers',
      MAX_SAVED_PROVIDERS - savedProviders.length,
      (row) => row.providerSlug,
      new Set(savedProviders.map((row) => row.providerSlug)),
    );
    if (extraProviders.length > 0) {
      if (state.plans.length === 0) {
        const ts = nowIso();
        const planId = newId();
        state.plans = [
          {
            id: planId,
            label: 'My coverage research',
            protectFocus: [],
            status: 'active',
            createdAt: ts,
            updatedAt: ts,
            savedProviderIds: [],
          },
        ];
        state.activePlanId = planId;
      }
      const attached = extraProviders.map((row) => attachOverflowProvider(row, state));
      savedProviders = [...savedProviders, ...attached];
    }
  } else {
    savedProviders = savedProviders.slice(0, MAX_SAVED_PROVIDERS);
  }
  const next: MyInsuranceState = {
    version: 2,
    activePlanId: state.activePlanId,
    plans: state.plans,
    savedProviders,
    owner,
  };
  if (isOpaqueAccountId(accountId)) {
    if (next.plans.length > MAX_PLANS) {
      pushAccountOverflow(accountId, { plans: next.plans.slice(MAX_PLANS) });
      next.plans = next.plans.slice(0, MAX_PLANS);
    } else if (next.plans.length < MAX_PLANS) {
      const extraPlans = pullOverflowRows<CoveragePlan>(
        accountId,
        'plans',
        MAX_PLANS - next.plans.length,
        (row) => row.id,
        new Set(next.plans.map((row) => row.id)),
      );
      if (extraPlans.length > 0) {
        next.plans = [...next.plans, ...extraPlans];
      }
    }
  } else {
    next.plans = next.plans.slice(0, MAX_PLANS);
  }
  if (isOpaqueAccountId(accountId)) {
    const plan =
      next.plans.find((p) => p.id === next.activePlanId) ?? next.plans[0];
    if (plan) {
      const existing = plan.toolSnapshots ?? [];
      if (existing.length > SNAPSHOT_DEVICE_CAP) {
        pushAccountOverflow(accountId, { snapshots: existing.slice(SNAPSHOT_DEVICE_CAP) });
        plan.toolSnapshots = existing.slice(0, SNAPSHOT_DEVICE_CAP);
        next.plans = next.plans.map((p) => (p.id === plan.id ? plan : p));
      } else if (existing.length < SNAPSHOT_DEVICE_CAP) {
        const extraSnaps = pullOverflowRows<ToolSnapshot>(
          accountId,
          'snapshots',
          SNAPSHOT_DEVICE_CAP - existing.length,
          (row) => row.id,
          new Set(existing.map((row) => row.id)),
        );
        if (extraSnaps.length > 0) {
          plan.toolSnapshots = [...existing, ...extraSnaps];
          next.plans = next.plans.map((p) => (p.id === plan.id ? plan : p));
        }
      }
    }
  }
  try {
    const json = JSON.stringify(next);
    writePartitionedItem(MY_INSURANCE_STORE_KEY, json);
    // Keep previous key written for one release on the same partition
    try {
      writePartitionedItem(MY_INSURANCE_STORE_KEY_LEGACY, json);
    } catch {
      /* legacy key optional */
    }
    try {
      syncLegacyShortlist(next);
    } catch {
      /* non-fatal */
    }
    dispatchChange();
    noteSaveResult({ ok: true });
    return { ok: true };
  } catch (e) {
    const msg =
      e instanceof DOMException && e.name === 'QuotaExceededError'
        ? 'Storage full — could not save My Insurance on this device.'
        : 'Could not save My Insurance on this device (storage blocked or unavailable).';
    if (typeof console !== 'undefined') {
      console.warn('[my-insurance]', msg, e);
    }
    const fail = { ok: false as const, error: msg };
    noteSaveResult(fail);
    return fail;
  }
}

function migrateFromLegacyGuestProviders(): MyInsuranceState {
  if (!isBrowser()) return emptyState();
  try {
    const raw = readGuestItem(GUEST_SAVED_PROVIDERS_KEY);
    if (!raw) return emptyState();
    const legacy = JSON.parse(raw) as GuestSavedProvider[];
    if (!Array.isArray(legacy) || legacy.length === 0) return emptyState();

    const ts = nowIso();
    const planId = newId();
    const savedProviders: SavedProvider[] = legacy.slice(0, MAX_SAVED_PROVIDERS).map((g) => {
      const id = newId();
      return {
        id,
        planId,
        providerSlug: g.providerSlug,
        providerName: g.providerName,
        profilePath: `/providers/${g.providerSlug}`,
        status: 'shortlisted' as const,
        savedAt: g.savedAt || ts,
        updatedAt: g.savedAt || ts,
      };
    });
    const plan: CoveragePlan = {
      id: planId,
      label: 'My coverage research',
      protectFocus: [],
      status: 'active',
      createdAt: ts,
      updatedAt: ts,
      savedProviderIds: savedProviders.map((p) => p.id),
    };
    const state: MyInsuranceState = {
      version: 2,
      activePlanId: planId,
      plans: [plan],
      savedProviders,
    };
    saveState(state);
    return state;
  } catch {
    return emptyState();
  }
}

/** Non-archived plans (library “open” set). */
export function listActivePlans(state?: MyInsuranceState): CoveragePlan[] {
  const s = state ?? loadState();
  return listNonArchived(s.plans);
}

/** Full library: open + archived, most recently updated first. */
export function listAllPlans(state?: MyInsuranceState): CoveragePlan[] {
  const s = state ?? loadState();
  return s.plans.slice().sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export function getPlanById(planId: string, state?: MyInsuranceState): CoveragePlan | null {
  const s = state ?? loadState();
  return s.plans.find((p) => p.id === planId) ?? null;
}

export function getActivePlan(state?: MyInsuranceState): CoveragePlan | null {
  const s = state ?? loadState();
  if (s.activePlanId) {
    const hit = s.plans.find((p) => p.id === s.activePlanId && p.status !== 'archived');
    if (hit) return hit;
  }
  return listActivePlans(s)[0] ?? null;
}

/** Switch HQ active plan. Unarchives if needed so Open from library works. */
export function setActivePlan(planId: string): CoveragePlan | null {
  const state = loadState();
  const idx = state.plans.findIndex((p) => p.id === planId);
  if (idx < 0) return null;
  const ts = nowIso();
  const plan: CoveragePlan = {
    ...state.plans[idx],
    status: 'active',
    updatedAt: ts,
  };
  state.plans[idx] = plan;
  state.activePlanId = plan.id;
  saveState(state);
  return plan;
}

export function getProvidersForPlan(
  planId: string,
  state?: MyInsuranceState
): SavedProvider[] {
  const s = state ?? loadState();
  const plan = s.plans.find((p) => p.id === planId);
  if (!plan) return [];
  const byId = new Map(s.savedProviders.map((p) => [p.id, p]));
  return plan.savedProviderIds
    .map((id) => byId.get(id))
    .filter((p): p is SavedProvider => Boolean(p));
}

export type UpsertPlanInput = {
  id?: string;
  label: string;
  protectFocus?: ProtectFocus[];
  location?: CoveragePlan['location'];
  notes?: string;
  status?: PlanStatus;
};

type PlanStatus = CoveragePlan['status'];

/**
 * Spec name: upsertPlan — create or update.
 * Phase D: creating a plan does NOT archive siblings; sets activePlanId to the new/updated plan
 * when status is active (non-archived).
 */
export function upsertPlan(input: UpsertPlanInput): CoveragePlan {
  const state = loadState();
  const ts = nowIso();
  const label = input.label.trim() || 'My coverage research';

  if (input.id) {
    const idx = state.plans.findIndex((p) => p.id === input.id);
    if (idx >= 0) {
      const next: CoveragePlan = {
        ...state.plans[idx],
        label,
        protectFocus: input.protectFocus ?? state.plans[idx].protectFocus,
        location: input.location !== undefined ? input.location : state.plans[idx].location,
        notes: input.notes !== undefined ? input.notes : state.plans[idx].notes,
        status: input.status ?? state.plans[idx].status,
        updatedAt: ts,
      };
      state.plans[idx] = next;
      if (next.status === 'active') {
        state.activePlanId = next.id;
      } else if (state.activePlanId === next.id) {
        state.activePlanId = listNonArchived(state.plans)[0]?.id ?? null;
      }
      saveState(state);
      return next;
    }
  }

  return createPlan({
    label,
    protectFocus: input.protectFocus,
    location: input.location,
    notes: input.notes,
    makeActive: true,
  });
}

/** Create a new plan in the library (does not archive existing plans). */
export function createPlan(input: {
  label?: string;
  protectFocus?: ProtectFocus[];
  location?: CoveragePlan['location'];
  notes?: string;
  makeActive?: boolean;
}): CoveragePlan {
  const state = loadState();
  const ts = nowIso();
  const plan: CoveragePlan = {
    id: newId(),
    label: (input.label?.trim() || 'My coverage research').slice(0, 120),
    protectFocus: input.protectFocus ?? [],
    location: input.location,
    notes: input.notes,
    status: 'active',
    createdAt: ts,
    updatedAt: ts,
    savedProviderIds: [],
    toolSnapshots: [],
    owner: ownerForNewPlan(),
  };
  state.plans = [plan, ...state.plans].slice(0, MAX_PLANS);
  if (input.makeActive !== false) {
    state.activePlanId = plan.id;
  } else if (!state.activePlanId) {
    state.activePlanId = plan.id;
  }
  saveState(state);
  return plan;
}

export function archivePlan(planId: string): void {
  const state = loadState();
  const ts = nowIso();
  state.plans = state.plans.map((p) =>
    p.id === planId ? { ...p, status: 'archived' as const, updatedAt: ts } : p
  );
  if (state.activePlanId === planId) {
    state.activePlanId = listNonArchived(state.plans)[0]?.id ?? null;
  }
  saveState(state);
}

/** Permanently remove plan + its providers/snapshots. */
export function deletePlan(planId: string): void {
  const state = loadState();
  const plan = state.plans.find((p) => p.id === planId);
  if (!plan) return;
  const removeIds = new Set(plan.savedProviderIds);
  state.savedProviders = state.savedProviders.filter(
    (p) => p.planId !== planId && !removeIds.has(p.id)
  );
  state.plans = state.plans.filter((p) => p.id !== planId);
  if (state.activePlanId === planId) {
    state.activePlanId = listNonArchived(state.plans)[0]?.id ?? null;
  }
  saveState(state);
}

/** Clone plan + providers + snapshots with new ids; becomes active. */
export function duplicatePlan(planId: string): CoveragePlan | null {
  const state = loadState();
  const source = state.plans.find((p) => p.id === planId);
  if (!source) return null;
  const ts = nowIso();
  const newPlanId = newId();
  const idMap = new Map<string, string>();
  const clonedProviders: SavedProvider[] = getProvidersForPlan(planId, state).map((p) => {
    const nid = newId();
    idMap.set(p.id, nid);
    return {
      ...p,
      id: nid,
      planId: newPlanId,
      savedAt: ts,
      updatedAt: ts,
    };
  });
  const plan: CoveragePlan = {
    ...source,
    id: newPlanId,
    label: `${source.label} (copy)`.slice(0, 120),
    status: 'active',
    createdAt: ts,
    updatedAt: ts,
    savedProviderIds: clonedProviders.map((p) => p.id),
    toolSnapshots: (source.toolSnapshots ?? []).map((s) => ({
      ...s,
      id: newId(),
      capturedAt: ts,
    })),
  };
  state.plans = [plan, ...state.plans].slice(0, MAX_PLANS);
  state.savedProviders = [...clonedProviders, ...state.savedProviders];
  state.activePlanId = plan.id;
  saveState(state);
  return plan;
}

export function renamePlan(planId: string, label: string): CoveragePlan | null {
  const existing = loadState().plans.find((p) => p.id === planId);
  if (!existing) return null;
  return upsertPlan({
    id: planId,
    label: label.trim() || existing.label,
    protectFocus: existing.protectFocus,
    location: existing.location,
    notes: existing.notes,
    status: existing.status,
  });
}

/** Counts for library cards */
export function getPlanStats(
  planId: string,
  state?: MyInsuranceState
): { shortlist: number; providers: number; snapshots: number } {
  const s = state ?? loadState();
  const providers = getProvidersForPlan(planId, s);
  return {
    shortlist: getShortlisted(providers).length,
    providers: providers.length,
    snapshots: (s.plans.find((p) => p.id === planId)?.toolSnapshots ?? []).length,
  };
}

export type UpsertSavedProviderInput = {
  providerSlug: string;
  providerName: string;
  profilePath?: string;
  planId?: string | null;
  licenseSummary?: string;
  lines?: string[];
  status?: ProviderResearchStatus;
  notes?: string;
  city?: string;
  state?: string;
  /**
   * When shortlist is full and desired status is shortlisted:
   * - block (default): return shortlist_full without writing shortlisted status
   * - demote_oldest: move oldest shortlisted → researching, then shortlist this one
   * - replace_slug: demote specific shortlisted slug → researching, then shortlist this one
   */
  shortlistPolicy?: 'block' | 'demote_oldest' | 'replace_slug';
  replaceShortlistedSlug?: string;
};

export type UpsertSavedProviderResult =
  | { ok: true; provider: SavedProvider; alreadySaved: boolean; created: boolean }
  | {
      ok: false;
      reason: 'shortlist_full';
      message: string;
      shortlisted: SavedProvider[];
      /** Provider may still exist as researching if we only blocked shortlist */
      provider?: SavedProvider;
    };

/** Spec name: upsertSavedProvider — Phase B enforces shortlist cap of 3. */
export function upsertSavedProvider(
  input: UpsertSavedProviderInput
): UpsertSavedProviderResult {
  const state = loadState();
  let plan =
    (input.planId
      ? state.plans.find((p) => p.id === input.planId)
      : getActivePlan(state)) ?? null;

  if (!plan) {
    plan = upsertPlan({ label: 'My coverage research' });
    Object.assign(state, loadState());
    plan = getActivePlan(state)!;
  }

  const profilePath = input.profilePath || `/providers/${input.providerSlug}`;
  const existing = state.savedProviders.find(
    (p) => p.providerSlug === input.providerSlug && (p.planId === plan!.id || !p.planId)
  );
  const ts = nowIso();
  const desiredStatus: ProviderResearchStatus =
    input.status ?? (existing ? existing.status : 'researching');

  let planProviders = providersOnPlan(plan, state.savedProviders);
  const gate = gateShortlistAdd(planProviders, input.providerSlug, desiredStatus);

  if (!gate.ok) {
    const policy = input.shortlistPolicy ?? 'block';
    if (policy === 'block') {
      // Still allow save as researching if not already saved
      if (!existing && desiredStatus === 'shortlisted') {
        // don't auto-save on blocked shortlist — caller shows modal
        return {
          ok: false,
          reason: 'shortlist_full',
          message: gate.message,
          shortlisted: gate.shortlisted,
        };
      }
      if (existing && desiredStatus === 'shortlisted' && existing.status !== 'shortlisted') {
        return {
          ok: false,
          reason: 'shortlist_full',
          message: gate.message,
          shortlisted: gate.shortlisted,
          provider: existing,
        };
      }
    } else if (policy === 'demote_oldest') {
      const oldest = [...getShortlisted(planProviders)].sort((a, b) =>
        a.updatedAt > b.updatedAt ? 1 : -1
      )[0];
      if (oldest) {
        state.savedProviders = state.savedProviders.map((p) =>
          p.id === oldest.id
            ? { ...p, status: 'researching' as const, updatedAt: ts }
            : p
        );
      }
    } else if (policy === 'replace_slug' && input.replaceShortlistedSlug) {
      state.savedProviders = state.savedProviders.map((p) =>
        p.providerSlug === input.replaceShortlistedSlug &&
        (p.planId === plan!.id || plan!.savedProviderIds.includes(p.id))
          ? { ...p, status: 'researching' as const, updatedAt: ts }
          : p
      );
    }
    // refresh plan providers after demote
    planProviders = providersOnPlan(plan, state.savedProviders);
    const gate2 = gateShortlistAdd(planProviders, input.providerSlug, desiredStatus);
    if (!gate2.ok) {
      return {
        ok: false,
        reason: 'shortlist_full',
        message: gate2.message,
        shortlisted: gate2.shortlisted,
      };
    }
  }

  if (existing) {
    const alreadySame =
      existing.status === desiredStatus &&
      existing.providerName === (input.providerName || existing.providerName);
    const updated: SavedProvider = {
      ...existing,
      providerName: input.providerName || existing.providerName,
      profilePath,
      licenseSummary: input.licenseSummary ?? existing.licenseSummary,
      lines: input.lines ?? existing.lines,
      status: desiredStatus,
      notes: input.notes ?? existing.notes,
      city: input.city ?? existing.city,
      state: input.state ?? existing.state,
      planId: plan.id,
      updatedAt: ts,
      savedAt: existing.savedAt || existing.createdAt || ts,
    };
    state.savedProviders = state.savedProviders.map((p) =>
      p.id === existing.id ? updated : p
    );
    if (!plan.savedProviderIds.includes(existing.id)) {
      plan.savedProviderIds = [existing.id, ...plan.savedProviderIds];
    }
    plan.updatedAt = ts;
    state.plans = state.plans.map((p) => (p.id === plan!.id ? plan! : p));
    state.activePlanId = plan.id;
    saveState(state);
    return {
      ok: true,
      provider: updated,
      alreadySaved: true,
      created: false,
      // alreadySame unused but available for callers via alreadySaved
    };
  }

  const saved: SavedProvider = {
    id: newId(),
    planId: plan.id,
    providerSlug: input.providerSlug,
    providerName: input.providerName,
    profilePath,
    licenseSummary: input.licenseSummary,
    lines: input.lines,
    status: desiredStatus,
    notes: input.notes,
    city: input.city,
    state: input.state,
    savedAt: ts,
    updatedAt: ts,
    owner: ownerForNewPlan(),
  };
  state.savedProviders = [saved, ...state.savedProviders];
  plan.savedProviderIds = [saved.id, ...plan.savedProviderIds.filter((id) => id !== saved.id)];
  plan.updatedAt = ts;
  state.plans = state.plans.map((p) => (p.id === plan!.id ? plan! : p));
  state.activePlanId = plan.id;
  saveState(state);
  return { ok: true, provider: saved, alreadySaved: false, created: true };
}

/** Force-add as researching (never blocked by shortlist cap). */
export function saveAsResearching(input: UpsertSavedProviderInput): UpsertSavedProviderResult {
  return upsertSavedProvider({ ...input, status: 'researching', shortlistPolicy: 'block' });
}

/** Move provider to shortlisted, demoting oldest if full. */
export function shortlistWithDemoteOldest(
  input: UpsertSavedProviderInput
): UpsertSavedProviderResult {
  return upsertSavedProvider({
    ...input,
    status: 'shortlisted',
    shortlistPolicy: 'demote_oldest',
  });
}

/** Move provider to shortlisted, demoting a chosen shortlisted slug. */
export function shortlistReplacing(
  input: UpsertSavedProviderInput,
  replaceShortlistedSlug: string
): UpsertSavedProviderResult {
  return upsertSavedProvider({
    ...input,
    status: 'shortlisted',
    shortlistPolicy: 'replace_slug',
    replaceShortlistedSlug,
  });
}

export { SHORTLIST_CAP, getShortlisted, getResearching, getHistory, providersOnPlan } from '@/lib/my-insurance/shortlist-rules';

/** Spec name: removeSavedProvider */
export function removeSavedProvider(providerSlug: string, planId?: string): void {
  const state = loadState();
  const plan = planId
    ? state.plans.find((p) => p.id === planId)
    : getActivePlan(state);
  const toRemove = state.savedProviders.filter(
    (p) =>
      p.providerSlug === providerSlug &&
      (!plan || p.planId === plan.id || plan.savedProviderIds.includes(p.id))
  );
  if (toRemove.length > 0) {
    const removeIds = new Set(toRemove.map((p) => p.id));
    state.savedProviders = state.savedProviders.filter((p) => !removeIds.has(p.id));
    const ts = nowIso();
    state.plans = state.plans.map((p) => ({
      ...p,
      savedProviderIds: p.savedProviderIds.filter((id) => !removeIds.has(id)),
      updatedAt: ts,
    }));
    saveState(state);
    const accountId = activeAccountPartition();
    if (isOpaqueAccountId(accountId) && typeof localStorage !== 'undefined') {
      markProviderUnsaved(localStorage, accountId, providerSlug);
    }
  }
}

export function updateSavedProviderStatus(
  savedId: string,
  status: ProviderResearchStatus,
  options?: { shortlistPolicy?: UpsertSavedProviderInput['shortlistPolicy']; replaceShortlistedSlug?: string }
): UpsertSavedProviderResult | { ok: true; provider: SavedProvider } {
  const state = loadState();
  const existing = state.savedProviders.find((p) => p.id === savedId);
  if (!existing) {
    return {
      ok: false,
      reason: 'shortlist_full',
      message: 'Provider not found',
      shortlisted: [],
    };
  }
  return upsertSavedProvider({
    providerSlug: existing.providerSlug,
    providerName: existing.providerName,
    profilePath: existing.profilePath,
    planId: existing.planId,
    status,
    city: existing.city,
    state: existing.state,
    notes: existing.notes,
    licenseSummary: existing.licenseSummary,
    lines: existing.lines,
    shortlistPolicy: options?.shortlistPolicy,
    replaceShortlistedSlug: options?.replaceShortlistedSlug,
  });
}

export function isProviderSaved(providerSlug: string, state?: MyInsuranceState): boolean {
  const s = state ?? loadState();
  const plan = getActivePlan(s);
  if (!plan) return s.savedProviders.some((p) => p.providerSlug === providerSlug);
  const ids = new Set(plan.savedProviderIds);
  return s.savedProviders.some(
    (p) => p.providerSlug === providerSlug && (ids.has(p.id) || p.planId === plan.id)
  );
}

export function guestSavedCount(): number {
  const plan = getActivePlan();
  if (!plan) return loadState().savedProviders.length;
  return getProvidersForPlan(plan.id).length;
}

// ── Backward-compatible aliases used by Phase A UI ──────────────────────────

export const loadMyInsuranceStore = loadState;
export const ensureActivePlan = (input: {
  label?: string;
  protectFocus?: ProtectFocus[];
  location?: CoveragePlan['location'];
  notes?: string;
} = {}): CoveragePlan => {
  const existing = getActivePlan();
  if (existing) {
    const hasDetailsUpdate =
      Boolean(input.protectFocus) ||
      Boolean(input.location) ||
      typeof input.notes === 'string';
    if (hasDetailsUpdate) {
      return upsertPlan({
        id: existing.id,
        label: input.label ?? existing.label,
        protectFocus: input.protectFocus ?? existing.protectFocus,
        location: input.location ?? existing.location,
        notes: input.notes !== undefined ? input.notes : existing.notes,
      });
    }
    return existing;
  }
  return upsertPlan({
    label: input.label ?? 'My coverage research',
    protectFocus: input.protectFocus,
    location: input.location,
    notes: input.notes,
  });
};

export const updatePlan = (
  planId: string,
  patch: Partial<Pick<CoveragePlan, 'label' | 'protectFocus' | 'location' | 'notes' | 'status'>>
): CoveragePlan | null => {
  const existing = loadState().plans.find((p) => p.id === planId);
  if (!existing) return null;
  return upsertPlan({
    id: planId,
    label: patch.label ?? existing.label,
    protectFocus: patch.protectFocus ?? existing.protectFocus,
    location: patch.location ?? existing.location,
    notes: patch.notes !== undefined ? patch.notes : existing.notes,
    status: patch.status ?? existing.status,
  });
};

export const saveProviderToPlan = (input: {
  providerSlug: string;
  providerName: string;
  city?: string;
  state?: string;
  profilePath?: string;
  status?: ProviderResearchStatus;
  notes?: string;
  licenseSummary?: string;
  lines?: string[];
  planId?: string;
  shortlistPolicy?: UpsertSavedProviderInput['shortlistPolicy'];
  replaceShortlistedSlug?: string;
}): UpsertSavedProviderResult => upsertSavedProvider(input);

export const removeProviderFromPlan = removeSavedProvider;

export type AddToolSnapshotInput = {
  toolId: string;
  title: string;
  summary: string;
  href: string;
  payload?: Record<string, unknown>;
  planId?: string;
};

/** Phase C — attach educational tool result to active plan. */
export function addToolSnapshot(input: AddToolSnapshotInput): ToolSnapshot | null {
  const state = loadState();
  let plan =
    (input.planId
      ? state.plans.find((p) => p.id === input.planId)
      : getActivePlan(state)) ?? null;
  if (!plan) {
    plan = upsertPlan({ label: 'My coverage research' });
    Object.assign(state, loadState());
    plan = getActivePlan(state)!;
  }
  const snap: ToolSnapshot = {
    id: newId(),
    toolId: input.toolId,
    title: input.title.trim() || 'Tool result',
    summary: input.summary.trim() || 'Saved research note',
    href: input.href || '/tools',
    capturedAt: nowIso(),
    payload: input.payload,
    owner: ownerForNewPlan(),
  };
  const existing = plan.toolSnapshots ?? [];
  const nextSnaps = [snap, ...existing.filter((s) => s.toolId !== snap.toolId)];
  const nextPlan: CoveragePlan = {
    ...plan,
    toolSnapshots: nextSnaps,
    updatedAt: nowIso(),
  };
  state.plans = state.plans.map((p) => (p.id === plan!.id ? nextPlan : p));
  state.activePlanId = plan.id;
  const result = saveState(state);
  if (!result.ok) return null;
  return snap;
}

export function removeToolSnapshot(snapshotId: string, planId?: string): void {
  const state = loadState();
  const plan = planId
    ? state.plans.find((p) => p.id === planId)
    : getActivePlan(state);
  if (!plan) return;
  const nextPlan: CoveragePlan = {
    ...plan,
    toolSnapshots: (plan.toolSnapshots ?? []).filter((s) => s.id !== snapshotId),
    updatedAt: nowIso(),
  };
  state.plans = state.plans.map((p) => (p.id === plan!.id ? nextPlan : p));
  saveState(state);
  const accountId = activeAccountPartition();
  if (isOpaqueAccountId(accountId) && typeof localStorage !== 'undefined') {
    markImportAttemptCompleted(
      localStorage,
      calculatorImportFingerprint(accountId, { id: snapshotId, toolId: '', title: '' }),
    );
  }
}

export function getToolSnapshots(planId?: string): ToolSnapshot[] {
  const plan = planId
    ? loadState().plans.find((p) => p.id === planId)
    : getActivePlan();
  return plan?.toolSnapshots ?? [];
}

function calculatorAlreadyImported(accountId: string, snap: ToolSnapshot): boolean {
  if (typeof localStorage === 'undefined') return false;
  return importAttemptCompleted(localStorage, calculatorImportFingerprint(accountId, snap));
}

/** Guest-labelled calculator snapshots, plus this account's copy for a failed-upload retry. */
export function guestCalculatorSnapshotsForMerge(): ToolSnapshot[] {
  const accountId = activeAccountPartition();
  if (!accountId || !isBrowser()) return [];
  try {
    const byId = new Map<string, ToolSnapshot>();
    const take = (snaps: ToolSnapshot[]) => {
      for (const snap of snaps) {
        if (!guestRowEligibleForAccountUpload({ owner: snap.owner }, accountId)) continue;
        if (calculatorAlreadyImported(accountId, snap)) continue;
        if (!byId.has(snap.id)) byId.set(snap.id, snap);
      }
    };
    const raw = readGuestItem(MY_INSURANCE_STORE_KEY) || readGuestItem(MY_INSURANCE_STORE_KEY_LEGACY);
    if (raw) {
      const parsed = normalizeState(JSON.parse(raw));
      if (parsed) take(parsed.plans.flatMap((plan) => plan.toolSnapshots ?? []));
    }
    take(loadState().plans.flatMap((plan) => plan.toolSnapshots ?? []));
    take(loadAccountOverflow(accountId).snapshots as ToolSnapshot[]);
    return [...byId.values()];
  } catch {
    return [];
  }
}

export function planHasGuestDetails(plan: CoveragePlan): boolean {
  const defaultLabel = 'My coverage research';
  const label = (plan.label || '').trim();
  const hasLabel = Boolean(label) && label !== defaultLabel;
  const hasFocus = Array.isArray(plan.protectFocus) && plan.protectFocus.length > 0;
  const loc = plan.location;
  const hasLocation = Boolean(loc && (loc.zip || loc.state || loc.city || loc.label));
  const hasNotes = Boolean((plan.notes || '').trim());
  return hasLabel || hasFocus || hasLocation || hasNotes;
}

function coveragePlanDetailsKey(
  plan: Pick<CoveragePlan, 'label' | 'notes' | 'location' | 'protectFocus'>,
): string {
  const loc = plan.location || {};
  return JSON.stringify([
    (plan.label || '').trim(),
    (plan.notes || '').trim(),
    loc.zip || '',
    loc.state || '',
    loc.city || '',
    loc.label || '',
    [...(plan.protectFocus || [])].slice().sort(),
  ]);
}

function copyGuestPlansIntoAccount(
  accountState: MyInsuranceState,
  guestPlans: CoveragePlan[],
  accountId: string,
): { state: MyInsuranceState; leftover: CoveragePlan[] } {
  const sources = guestPlans.filter(planHasGuestDetails);
  if (sources.length === 0) return { state: accountState, leftover: [] };
  let plans = [...accountState.plans];
  let activePlanId = accountState.activePlanId;
  const leftover: CoveragePlan[] = [];
  const ts = nowIso();
  for (const source of sources) {
    if (plans.length >= MAX_PLANS) {
      leftover.push(source);
      continue;
    }
    const next: CoveragePlan = {
      id: newId(),
      label: source.label,
      protectFocus: source.protectFocus,
      location: source.location,
      notes: source.notes,
      status: 'active',
      createdAt: source.createdAt || ts,
      updatedAt: ts,
      savedProviderIds: [],
      toolSnapshots: [],
      owner: accountId,
    };
    plans = [next, ...plans];
    if (!activePlanId) activePlanId = next.id;
  }
  return {
    state: {
      ...accountState,
      plans: plans.slice(0, MAX_PLANS),
      activePlanId,
    },
    leftover,
  };
}

function splitOwnedRows<T extends { owner?: string }>(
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

/** After a successful import, relabel guest rows as this account and leave unlabelled rows on the guest key. */
export function claimImportedGuestStore(accountId: string): void {
  if (!isBrowser() || !isOpaqueAccountId(accountId)) return;
  try {
    const raw =
      readGuestItem(MY_INSURANCE_STORE_KEY) || readGuestItem(MY_INSURANCE_STORE_KEY_LEGACY);
    if (!raw) return;
    const parsed = normalizeState(JSON.parse(raw));
    if (!parsed) return;

    const providers = splitOwnedRows(parsed.savedProviders, accountId);
    const claimedSnaps = parsed.plans.flatMap(
      (plan) => splitOwnedRows(plan.toolSnapshots ?? [], accountId).claimed,
    );
    const guestStoreEligible = guestRowEligibleForAccountUpload(
      { owner: parsed.owner },
      accountId,
    );
    const guestPlansEligible = parsed.plans.filter(
      (plan) =>
        planHasGuestDetails(plan) &&
        (guestRowEligibleForAccountUpload({ owner: plan.owner }, accountId) ||
          guestStoreEligible),
    );
    if (
      providers.claimed.length === 0 &&
      claimedSnaps.length === 0 &&
      guestPlansEligible.length === 0
    ) {
      return;
    }

    let accountState = loadState();
    let leftoverPlans: CoveragePlan[] = [];
    if (guestPlansEligible.length > 0) {
      const copied = copyGuestPlansIntoAccount(accountState, guestPlansEligible, accountId);
      accountState = copied.state;
      leftoverPlans = copied.leftover;
    }
    if (accountState.plans.length === 0) {
      createPlan({
        label: 'My coverage research',
      });
      accountState = loadState();
    }

    const existingSlugs = new Set(accountState.savedProviders.map((p) => p.providerSlug));
    for (const row of providers.claimed) {
      if (existingSlugs.has(row.providerSlug)) continue;
      if (accountState.savedProviders.length >= MAX_SAVED_PROVIDERS) break;
      accountState.savedProviders = [{ ...row, owner: accountId }, ...accountState.savedProviders];
      existingSlugs.add(row.providerSlug);
      const plan =
        accountState.plans.find((p) => p.id === accountState.activePlanId) ??
        accountState.plans[0];
      if (plan && !plan.savedProviderIds.includes(row.id)) {
        plan.savedProviderIds = [row.id, ...plan.savedProviderIds];
      }
    }
    if (claimedSnaps.length > 0) {
      const plan =
        accountState.plans.find((p) => p.id === accountState.activePlanId) ??
        accountState.plans[0];
      if (plan) {
        const existing = plan.toolSnapshots ?? [];
        const seen = new Set(existing.map((s) => `${s.toolId}::${s.title}`));
        const nextSnaps = [...existing];
        for (const snap of claimedSnaps) {
          const key = `${snap.toolId}::${snap.title}`;
          if (seen.has(key)) continue;
          if (nextSnaps.length >= SNAPSHOT_DEVICE_CAP) break;
          seen.add(key);
          nextSnaps.unshift({ ...snap, owner: accountId });
        }
        plan.toolSnapshots = nextSnaps;
        accountState.plans = accountState.plans.map((p) => (p.id === plan.id ? plan : p));
      }
    }
    saveState({ ...accountState, owner: accountId });

    const confirmed = loadState();
    const confirmedSlugs = new Set(confirmed.savedProviders.map((p) => p.providerSlug));
    const confirmedSnapIds = new Set(
      confirmed.plans.flatMap((p) => (p.toolSnapshots ?? []).map((s) => s.id)),
    );
    const leftoverProviders = providers.claimed.filter(
      (row) => !confirmedSlugs.has(row.providerSlug),
    );
    const leftoverSnaps = claimedSnaps.filter((snap) => !confirmedSnapIds.has(snap.id));
    if (leftoverProviders.length > 0 || leftoverSnaps.length > 0 || leftoverPlans.length > 0) {
      pushAccountOverflow(accountId, {
        providers: leftoverProviders,
        snapshots: leftoverSnaps,
        plans: leftoverPlans.map((plan) => ({ ...plan, owner: accountId })),
      });
    }
    const overflowPlans = loadAccountOverflow(accountId).plans as CoveragePlan[];
    const confirmedPlanKeys = new Set([
      ...confirmed.plans.map(coveragePlanDetailsKey),
      ...overflowPlans.map(coveragePlanDetailsKey),
    ]);
    const remainProviders = parsed.savedProviders.filter(
      (row) => !guestRowEligibleForAccountUpload(row, accountId),
    );
    const remainIds = new Set(remainProviders.map((p) => p.id));
    const remainState: MyInsuranceState = {
      ...parsed,
      savedProviders: remainProviders,
      plans: parsed.plans
        .filter((plan) => {
          const claimed =
            guestRowEligibleForAccountUpload({ owner: plan.owner }, accountId) ||
            (guestStoreEligible && planHasGuestDetails(plan));
          if (!claimed) return true;
          return !confirmedPlanKeys.has(coveragePlanDetailsKey(plan));
        })
        .map((plan) => ({
          ...plan,
          toolSnapshots: (plan.toolSnapshots ?? []).filter(
            (snap) => !guestRowEligibleForAccountUpload({ owner: snap.owner }, accountId),
          ),
          savedProviderIds: plan.savedProviderIds.filter((id) => remainIds.has(id)),
        })),
      owner: parsed.owner === 'guest' ? undefined : parsed.owner,
    };
    const remainHasUnlabelledDetails = remainState.plans.some(planHasGuestDetails);
    const remainEmpty =
      remainState.savedProviders.length === 0 &&
      remainState.plans.every((plan) => (plan.toolSnapshots ?? []).length === 0) &&
      !remainHasUnlabelledDetails;
    if (remainEmpty) {
      removeGuestItem(MY_INSURANCE_STORE_KEY);
      removeGuestItem(MY_INSURANCE_STORE_KEY_LEGACY);
    } else {
      writeGuestItem(MY_INSURANCE_STORE_KEY, JSON.stringify(remainState));
      writeGuestItem(MY_INSURANCE_STORE_KEY_LEGACY, JSON.stringify(remainState));
    }
  } catch {
    /* guest rows stay on the device */
  }
}

export function clearAllGuestPlans(): void {
  if (!isBrowser()) return;
  if (activeAccountPartition()) {
    removePartitionedItem(MY_INSURANCE_STORE_KEY);
    removePartitionedItem(MY_INSURANCE_STORE_KEY_LEGACY);
    removePartitionedItem(GUEST_SAVED_PROVIDERS_KEY);
  } else {
    localStorage.removeItem(MY_INSURANCE_STORE_KEY);
    localStorage.removeItem(MY_INSURANCE_STORE_KEY_LEGACY);
    localStorage.removeItem(GUEST_SAVED_PROVIDERS_KEY);
  }
  dispatchChange();
}
