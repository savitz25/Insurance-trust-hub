import type { GuestSavedProvider, PendingSaveAction } from '@/lib/my-insurance/types';
import {
  GUEST_SAVED_PROVIDERS_KEY,
  PENDING_SAVE_ACTION_KEY,
  POST_LOGIN_REDIRECT_KEY,
} from '@/lib/my-insurance/constants';
import {
  activeAccountPartition,
  isOpaqueAccountId,
  readGuestItem,
  readPartitionedItem,
  removeGuestItem,
  writeGuestItem,
  writePartitionedItem,
} from '@/lib/my-insurance/device-partition';
import { ownerForNewPlan } from '@/lib/my-insurance/plan-owner';
import { pullOverflowRows, pushAccountOverflow } from '@/lib/my-insurance/account-overflow';

const SHORTLIST_DEVICE_CAP = 50;

export function getGuestSavedProviders(): GuestSavedProvider[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = readPartitionedItem(GUEST_SAVED_PROVIDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as GuestSavedProvider[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Visible guest-base rows. Used so sign-in does not claim the shared device list. */
export function getBaseGuestSavedProviders(): GuestSavedProvider[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = readGuestItem(GUEST_SAVED_PROVIDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as GuestSavedProvider[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveGuestProvider(providerSlug: string, providerName: string): void {
  if (typeof window === 'undefined') return;
  const existing = getGuestSavedProviders().filter((p) => p.providerSlug !== providerSlug);
  existing.unshift({
    providerSlug,
    providerName,
    savedAt: new Date().toISOString(),
    owner: ownerForNewPlan(),
  });
  writeGuestShortlist(existing);
}

function writeGuestShortlist(rows: GuestSavedProvider[]): void {
  const accountId = activeAccountPartition();
  if (isOpaqueAccountId(accountId) && rows.length > SHORTLIST_DEVICE_CAP) {
    pushAccountOverflow(accountId, { shortlist: rows.slice(SHORTLIST_DEVICE_CAP) });
  }
  let next = rows.slice(0, SHORTLIST_DEVICE_CAP);
  if (isOpaqueAccountId(accountId) && next.length < SHORTLIST_DEVICE_CAP) {
    const extra = pullOverflowRows<GuestSavedProvider>(
      accountId,
      'shortlist',
      SHORTLIST_DEVICE_CAP - next.length,
      (row) => row.providerSlug,
      new Set(next.map((row) => row.providerSlug)),
    );
    if (extra.length > 0) next = [...next, ...extra];
  }
  writePartitionedItem(GUEST_SAVED_PROVIDERS_KEY, JSON.stringify(next));
}

export function removeGuestProvider(providerSlug: string): void {
  if (typeof window === 'undefined') return;
  const next = getGuestSavedProviders().filter((p) => p.providerSlug !== providerSlug);
  writeGuestShortlist(next);
  if (activeAccountPartition()) return;
  try {
    const raw = readGuestItem(GUEST_SAVED_PROVIDERS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as GuestSavedProvider[];
    if (!Array.isArray(parsed)) return;
    const remain = parsed.filter((p) => p.providerSlug !== providerSlug);
    if (remain.length === 0) removeGuestItem(GUEST_SAVED_PROVIDERS_KEY);
    else writeGuestItem(GUEST_SAVED_PROVIDERS_KEY, JSON.stringify(remain));
  } catch {
    /* guest shortlist stays as-is */
  }
}

export function clearGuestSavedProviders(): void {
  if (typeof window === 'undefined') return;
  writePartitionedItem(GUEST_SAVED_PROVIDERS_KEY, JSON.stringify([]));
}

export function stashPendingSaveAction(action: PendingSaveAction): void {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(PENDING_SAVE_ACTION_KEY, JSON.stringify(action));
}

export function consumePendingSaveAction(): PendingSaveAction | null {
  if (typeof window === 'undefined') return null;
  const raw = sessionStorage.getItem(PENDING_SAVE_ACTION_KEY);
  if (!raw) return null;
  sessionStorage.removeItem(PENDING_SAVE_ACTION_KEY);
  try {
    return JSON.parse(raw) as PendingSaveAction;
  } catch {
    return null;
  }
}

export function peekPendingSaveAction(): PendingSaveAction | null {
  if (typeof window === 'undefined') return null;
  const raw = sessionStorage.getItem(PENDING_SAVE_ACTION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PendingSaveAction;
  } catch {
    return null;
  }
}

export function stashPostLoginRedirect(path: string): void {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(POST_LOGIN_REDIRECT_KEY, path);
}

export function consumePostLoginRedirect(): string | null {
  if (typeof window === 'undefined') return null;
  const path = sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY);
  sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
  return path;
}
