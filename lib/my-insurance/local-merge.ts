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
 * Guest rows (no owner) may be offered for import. Account-evidence rows
 * without an owner stay hidden and are never uploaded.
 */
export function guestRowEligibleForAccountUpload(
  row: OwnedDeviceRow | null | undefined,
  accountId: string,
): boolean {
  if (!row || !isOpaqueAccountId(accountId)) return false;
  const owner = normalizePlanOwner(row.owner ?? row.userId ?? row.user_id);
  if (owner && owner !== 'guest' && owner !== accountId) return false;
  if (owner === accountId) return true;
  const cloudId = row.cloudId ?? row.cloud_id ?? row.basketId;
  if (typeof cloudId === 'string' && isOpaqueAccountId(cloudId) && owner == null) return false;
  if (row.accountOnly === true && owner == null) return false;
  return owner == null || owner === 'guest';
}

export function filterGuestRowsForAccountUpload<T extends OwnedDeviceRow>(
  rows: readonly T[],
  accountId: string,
): T[] {
  return rows.filter((row) => guestRowEligibleForAccountUpload(row, accountId));
}
