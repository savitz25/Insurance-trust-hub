import { ACCOUNT_PLAN_RELEASE_COOKIE } from '@/lib/my-insurance/account-plan-release-cookie';
import { PENDING_SAVE_ACTION_KEY } from '@/lib/my-insurance/constants';
import {
  activeAccountPartition,
  isOpaqueAccountId,
  migrateClassGDeviceData,
  rememberAccountPartition,
} from '@/lib/my-insurance/device-partition';
import {
  bumpAccountEpoch,
  markIdentityCheckFinished,
  markIdentityCheckPending,
} from '@/lib/my-insurance/plan-owner';

export { markIdentityCheckPending };

const DEVICE_EVENTS = [
  'ith-my-insurance-store',
  'ith-research-wallet',
  'ith-compare-tray',
  'ith-research-sessions',
  'ith-my-insurance-drug-basket',
] as const;

function notifyDeviceChanged(): void {
  if (typeof window === 'undefined') return;
  for (const type of DEVICE_EVENTS) {
    window.dispatchEvent(new CustomEvent(type));
  }
}

function migrateIfNeeded(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    migrateClassGDeviceData(localStorage);
  } catch {
    // A blocked store leaves guest keys in place.
  }
}

/** Sign-out, expiry, and account change all come through here. */
export function handleInsuranceAuthIdentity(nextAccountId: string | null): void {
  migrateIfNeeded();
  const previous = activeAccountPartition();
  const next = isOpaqueAccountId(nextAccountId) ? nextAccountId : null;
  rememberAccountPartition(next);
  const accountChanged = previous !== next;
  if (accountChanged) {
    bumpAccountEpoch();
    if (previous != null) {
      try {
        sessionStorage.removeItem(PENDING_SAVE_ACTION_KEY);
      } catch {
        // Session storage can be blocked.
      }
    }
    notifyDeviceChanged();
  }
  markIdentityCheckFinished();
}

/** Another tab removed the Supabase auth token. */
export function applyExternalAuthStorageEvent(key: string | null, newValue: string | null): boolean {
  if (!key || newValue) return false;
  if (!key.startsWith('sb-') || !key.includes('auth')) return false;
  handleInsuranceAuthIdentity(null);
  return true;
}

/** The server signed the account out. The cookie is shared by every tab. */
export function applyServerAccountPlanRelease(cookieHeader: string, clearCookie: () => void): boolean {
  const marker = `${ACCOUNT_PLAN_RELEASE_COOKIE}=1`;
  const present = cookieHeader.split(';').some((part) => part.trim() === marker);
  if (!present) return false;
  clearCookie();
  return true;
}
