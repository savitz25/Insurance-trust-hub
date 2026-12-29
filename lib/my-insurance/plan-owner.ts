/**
 * Who a device row or this tab's copy belongs to.
 * A missing label is an unknown owner. It is not guest research.
 */

import { activeAccountPartition, isOpaqueAccountId } from '@/lib/my-insurance/device-partition';

export const IDENTITY_PENDING_KEY = 'ith-insurance-identity-pending';
export const IDENTITY_CHECKED_KEY = 'ith-insurance-identity-checked';
export const ACCOUNT_EPOCH_KEY = 'ith-insurance-account-epoch';

export type PlanOwnerLabel = 'guest' | string;

export function normalizePlanOwner(value: unknown): PlanOwnerLabel | undefined {
  if (value === 'guest') return 'guest';
  if (typeof value === 'string' && isOpaqueAccountId(value)) return value;
  return undefined;
}

export function isIdentityPending(): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(IDENTITY_PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

export function hasFinishedIdentityCheck(): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(IDENTITY_CHECKED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markIdentityCheckFinished(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(IDENTITY_CHECKED_KEY, '1');
    sessionStorage.removeItem(IDENTITY_PENDING_KEY);
  } catch {
    // The next save stays unlabelled until a later check can record itself.
  }
}

export function armIdentityCheckIfUnchecked(): void {
  if (hasFinishedIdentityCheck()) return;
  markIdentityCheckPending();
}

export function markIdentityCheckPending(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(IDENTITY_PENDING_KEY, '1');
  } catch {
    // Session storage can be blocked. The row then stays unlabelled.
  }
}

export function readAccountEpoch(): string {
  if (typeof sessionStorage === 'undefined') return '0';
  try {
    return sessionStorage.getItem(ACCOUNT_EPOCH_KEY) || '0';
  } catch {
    return '0';
  }
}

export function bumpAccountEpoch(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const next = String((Number(readAccountEpoch()) || 0) + 1);
    sessionStorage.setItem(ACCOUNT_EPOCH_KEY, next);
  } catch {
    // ignore
  }
}

/**
 * A write that started under an account must not land after that account is gone.
 * An unlabelled write is not stale; the caller decides whether it is guest or unknown.
 */
export function staleAccountWrite(owner: unknown): boolean {
  const label = normalizePlanOwner(owner);
  if (!label || label === 'guest') return false;
  return label !== activeAccountPartition();
}

/** Owner for a brand-new row. Undefined means the sign-in check has not finished. */
export function ownerForNewPlan(): PlanOwnerLabel | undefined {
  if (isIdentityPending()) return undefined;
  const account = activeAccountPartition();
  if (isOpaqueAccountId(account)) return account;
  return 'guest';
}

export function browserHadAuthToken(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && key.startsWith('sb-') && key.includes('auth') && localStorage.getItem(key)) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}
