import { isOpaqueAccountId } from '@/lib/my-insurance/device-partition';
import { normalizePlanOwner } from '@/lib/my-insurance/plan-owner';

export type OwnedDeviceRow = {
  owner?: unknown;
  userId?: unknown;
  user_id?: unknown;
  cloudId?: unknown;
  cloud_id?: unknown;
  basketId?: unknown;
  accountOnly?: unknown;
};

/**
 * Signing in as account B must never upload rows that belong to account A.
 * Unlabelled older device rows stay on the device and are never uploaded.
 * New signed-out saves are labelled `guest`. Only `guest` and same-account
 * rows may go to cloud.
 */
export function guestRowEligibleForAccountUpload(
  row: OwnedDeviceRow | null | undefined,
  accountId: string,
): boolean {
  if (!row || !isOpaqueAccountId(accountId)) return false;
  const owner = normalizePlanOwner(row.owner ?? row.userId ?? row.user_id);
  if (owner === accountId) return true;
  return owner === 'guest';
}

export function filterGuestRowsForAccountUpload<T extends OwnedDeviceRow>(
  rows: readonly T[],
  accountId: string,
): T[] {
  return rows.filter((row) => guestRowEligibleForAccountUpload(row, accountId));
}
