import { GUEST_SAVED_PROVIDERS_KEY } from '@/lib/my-insurance/constants';
import {
  isOpaqueAccountId,
  readGuestItem,
  removeGuestItem,
  writeGuestItem,
  writePartitionedItem,
} from '@/lib/my-insurance/device-partition';
import { guestRowEligibleForAccountUpload } from '@/lib/my-insurance/local-merge';
import { getGuestSavedProviders } from '@/lib/my-insurance/guest-storage';
import type { GuestSavedProvider } from '@/lib/my-insurance/types';
import { claimImportedGuestStore } from '@/lib/my-insurance/storage';
import { claimImportedGuestSessions } from '@/lib/my-insurance/session-storage';
import { claimImportedGuestWallet } from '@/lib/my-insurance/research-wallet';
import { claimImportedGuestPrescriptions } from '@/lib/tools/prescription-basket';

function parseGuestShortlist(raw: string | null): GuestSavedProvider[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as GuestSavedProvider[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function claimImportedGuestShortlist(accountId: string): void {
  const guest = parseGuestShortlist(readGuestItem(GUEST_SAVED_PROVIDERS_KEY));
  const claimed = guest
    .filter((row) => guestRowEligibleForAccountUpload(row, accountId))
    .map((row) => ({ ...row, owner: accountId }));
  const remain = guest.filter((row) => !guestRowEligibleForAccountUpload(row, accountId));
  if (remain.length === 0) removeGuestItem(GUEST_SAVED_PROVIDERS_KEY);
  else writeGuestItem(GUEST_SAVED_PROVIDERS_KEY, JSON.stringify(remain));
  if (claimed.length === 0) return;
  const current = getGuestSavedProviders();
  const bySlug = new Map(current.map((row) => [row.providerSlug, row]));
  for (const row of claimed) bySlug.set(row.providerSlug, row);
  writePartitionedItem(GUEST_SAVED_PROVIDERS_KEY, JSON.stringify([...bySlug.values()].slice(0, 50)));
}

/**
 * After guest rows are imported into account A, relabel them as A's and move
 * them into A's partition so account B never imports them.
 */
export function claimImportedGuestData(accountId: string): void {
  if (typeof window === 'undefined' || !isOpaqueAccountId(accountId)) return;
  claimImportedGuestShortlist(accountId);
  claimImportedGuestStore(accountId);
  claimImportedGuestSessions(accountId);
  claimImportedGuestWallet(accountId);
  claimImportedGuestPrescriptions(accountId);
}
