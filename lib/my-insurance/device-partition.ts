/**
 * Device research is split by an opaque account id.
 * The id is a UUID. An email address is rejected.
 * Guest (Class G) rows stay on their existing keys and remain visible after sign-out.
 * Account-partition keys stay on the device and are hidden when that account
 * is not the active session. Rows are not deleted by a sign-out.
 */

export const ACTIVE_PARTITION_KEY = 'ith-active-account-partition';
export const HIDDEN_UNKNOWN_OWNER_KEY = 'ith-hidden-unknown-owner-v1';
export const GUEST_PARTITION = 'guest';
export const PARTITION_MIGRATED_KEY = 'ith-device-partition-migrated-v2';

export const CLASS_G_STORAGE_KEYS = [
  'ith:my-insurance:v1',
  'ith-my-insurance-store-v1',
  'ith-my-insurance-saved-providers-v1',
  'ith-my-insurance-compare-tray-v1',
  'ith-research-sessions-v1',
  'ith:research-wallet:v1',
  'ith:my-insurance-drug-basket:v1',
  'ith:prescription-basket:v1',
] as const;

/** Control records scoped to an account. Not guest research. Never live on the shared guest key. */
export const ACCOUNT_OVERFLOW_KEY = 'ith-account-overflow-v1';
export const WALLET_UNSYNCED_KEY = 'ith-wallet-unsynced-v1';
export const ACCOUNT_CONTROL_STORAGE_KEYS = [
  'ith-guest-import-attempts-v1',
  ACCOUNT_OVERFLOW_KEY,
  WALLET_UNSYNCED_KEY,
] as const;

export const ACCOUNT_SCOPED_STORAGE_KEYS = [
  ...CLASS_G_STORAGE_KEYS,
  ...ACCOUNT_CONTROL_STORAGE_KEYS,
] as const;

export type ClassGStorageKey = (typeof CLASS_G_STORAGE_KEYS)[number];

const OPAQUE_ACCOUNT_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isOpaqueAccountId(value: string | null | undefined): value is string {
  return typeof value === 'string' && OPAQUE_ACCOUNT_ID.test(value) && !value.includes('@');
}

export function storageKeyFor(base: string, partition: string): string {
  if (partition === GUEST_PARTITION) return base;
  if (!isOpaqueAccountId(partition)) throw new Error('partition_rejected');
  if (base.includes('@') && !CLASS_G_STORAGE_KEYS.includes(base as ClassGStorageKey)) {
    throw new Error('partition_rejected');
  }
  return `${base}::acct:${partition}`;
}

export function readActivePartition(raw: string | null): string | null {
  return isOpaqueAccountId(raw) ? raw : null;
}

export function rememberAccountPartition(userId: string | null): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    if (isOpaqueAccountId(userId)) sessionStorage.setItem(ACTIVE_PARTITION_KEY, userId);
    else sessionStorage.removeItem(ACTIVE_PARTITION_KEY);
  } catch {
    // Session storage can be blocked. Account rows then stay unread.
  }
}

export function activeAccountPartition(): string | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    return readActivePartition(sessionStorage.getItem(ACTIVE_PARTITION_KEY));
  } catch {
    return null;
  }
}

/** Sign-out hides account partitions by clearing the active id. It does not delete Class G keys. */
export function hideAccountResearchOnSignOut(storage: { removeItem: (key: string) => void }): void {
  storage.removeItem(ACTIVE_PARTITION_KEY);
}

export function clearAccountPartition(
  storage: { removeItem: (key: string) => void },
  accountId: string,
  bases: readonly string[] = ACCOUNT_SCOPED_STORAGE_KEYS,
): void {
  if (!isOpaqueAccountId(accountId)) throw new Error('partition_rejected');
  for (const base of bases) {
    storage.removeItem(storageKeyFor(base, accountId));
  }
}

export function activeStorageKey(base: string): string {
  const account = activeAccountPartition();
  return account ? storageKeyFor(base, account) : base;
}

export type DeviceStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

type HiddenBucket = Record<string, unknown>;

function readJson(storage: DeviceStorage, key: string): unknown {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function writeJson(storage: DeviceStorage, key: string, value: unknown): void {
  storage.setItem(key, JSON.stringify(value));
}

function readHidden(storage: DeviceStorage): HiddenBucket {
  const parsed = readJson(storage, HIDDEN_UNKNOWN_OWNER_KEY);
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return parsed as HiddenBucket;
  }
  return {};
}

function writeHidden(storage: DeviceStorage, bucket: HiddenBucket): void {
  writeJson(storage, HIDDEN_UNKNOWN_OWNER_KEY, bucket);
}

function hideUnknown(storage: DeviceStorage, base: string, payload: unknown): void {
  const bucket = readHidden(storage);
  const existing = bucket[base];
  if (Array.isArray(existing) && Array.isArray(payload)) {
    bucket[base] = [...existing, ...payload];
  } else if (existing == null) {
    bucket[base] = payload;
  } else if (Array.isArray(existing)) {
    bucket[base] = [...existing, payload];
  } else {
    bucket[base] = [existing, payload];
  }
  writeHidden(storage, bucket);
}

function ownerOf(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const row = value as Record<string, unknown>;
  const candidates = [row.owner, row.userId, row.user_id];
  for (const candidate of candidates) {
    if (candidate === 'guest') return 'guest';
    if (isOpaqueAccountId(typeof candidate === 'string' ? candidate : null)) {
      return candidate as string;
    }
  }
  return undefined;
}

function hasAccountEvidence(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  if (isOpaqueAccountId(typeof row.cloudId === 'string' ? row.cloudId : null)) return true;
  if (isOpaqueAccountId(typeof row.cloud_id === 'string' ? row.cloud_id : null)) return true;
  if (isOpaqueAccountId(typeof row.basketId === 'string' ? row.basketId : null)) return true;
  if (row.accountOnly === true) return true;
  if (typeof row.email === 'string' && row.email.includes('@')) return true;
  return false;
}

function appendAccountArray(storage: DeviceStorage, base: string, accountId: string, rows: unknown[]): void {
  const key = storageKeyFor(base, accountId);
  const existing = readJson(storage, key);
  const current = Array.isArray(existing) ? existing : existing ? [existing] : [];
  writeJson(storage, key, [...current, ...rows]);
}

function migrateArray(storage: DeviceStorage, base: string, rows: unknown[]): unknown[] {
  const guest: unknown[] = [];
  const byAccount = new Map<string, unknown[]>();
  const hidden: unknown[] = [];
  for (const row of rows) {
    const owner = ownerOf(row);
    if (owner === 'guest' || owner == null) {
      if (hasAccountEvidence(row) && owner == null) hidden.push(row);
      else guest.push(row);
      continue;
    }
    const list = byAccount.get(owner) ?? [];
    list.push(row);
    byAccount.set(owner, list);
  }
  for (const [accountId, list] of byAccount) {
    appendAccountArray(storage, base, accountId, list);
  }
  if (hidden.length > 0) hideUnknown(storage, base, hidden);
  return guest;
}

function migrateBlob(storage: DeviceStorage, base: string, blob: Record<string, unknown>): boolean {
  const owner = ownerOf(blob);
  if (isOpaqueAccountId(owner)) {
    const key = storageKeyFor(base, owner);
    if (!storage.getItem(key)) writeJson(storage, key, blob);
    return true;
  }
  if (Array.isArray(blob.savedProviders) || Array.isArray(blob.plans)) {
    const providers = Array.isArray(blob.savedProviders) ? blob.savedProviders : [];
    const guestProviders = migrateArray(storage, base, providers);
    if (guestProviders.length !== providers.length) {
      writeJson(storage, base, { ...blob, savedProviders: guestProviders, owner: 'guest' });
      return false;
    }
  }
  if (hasAccountEvidence(blob) && owner == null) {
    hideUnknown(storage, base, blob);
    return true;
  }
  return false;
}

/**
 * One-time split of existing base keys.
 * Guest data stays on the base key. Owned rows move to base::acct:<uuid>.
 * Account evidence without an owner is hidden and is never uploaded.
 * Signing in is not used as proof that guest data belongs to the new account.
 */
export function migrateClassGDeviceData(storage: DeviceStorage): void {
  try {
    if (storage.getItem(PARTITION_MIGRATED_KEY) === '1') return;
  } catch {
    return;
  }
  for (const base of CLASS_G_STORAGE_KEYS) {
    const parsed = readJson(storage, base);
    if (parsed == null) continue;
    if (Array.isArray(parsed)) {
      const guest = migrateArray(storage, base, parsed);
      if (guest.length > 0) writeJson(storage, base, guest);
      else storage.removeItem(base);
      continue;
    }
    if (parsed && typeof parsed === 'object') {
      const removeBase = migrateBlob(storage, base, parsed as Record<string, unknown>);
      if (removeBase) storage.removeItem(base);
    }
  }
  try {
    storage.setItem(PARTITION_MIGRATED_KEY, '1');
  } catch {
    // ignore
  }
}

function browserStorage(): DeviceStorage | null {
  if (typeof localStorage === 'undefined') return null;
  return localStorage;
}

export function readPartitionedItem(base: string): string | null {
  const storage = browserStorage();
  if (!storage) return null;
  try {
    migrateClassGDeviceData(storage);
    return storage.getItem(activeStorageKey(base));
  } catch {
    return null;
  }
}

export function writePartitionedItem(base: string, value: string): void {
  const storage = browserStorage();
  if (!storage) return;
  migrateClassGDeviceData(storage);
  storage.setItem(activeStorageKey(base), value);
}

export function removePartitionedItem(base: string): void {
  const storage = browserStorage();
  if (!storage) return;
  try {
    migrateClassGDeviceData(storage);
    storage.removeItem(activeStorageKey(base));
  } catch {
    // ignore
  }
}

/** Guest (base) key only. Signing in does not read this for display. */
export function readGuestItem(base: string): string | null {
  const storage = browserStorage();
  if (!storage) return null;
  try {
    migrateClassGDeviceData(storage);
    return storage.getItem(base);
  } catch {
    return null;
  }
}

/** Write the shared guest key, even while an account partition is active. */
export function writeGuestItem(base: string, value: string): void {
  const storage = browserStorage();
  if (!storage) return;
  migrateClassGDeviceData(storage);
  storage.setItem(base, value);
}

/** Always `base::acct:<uuid>`, even when the tab is signed out. */
export function readAccountScopedItem(base: string, accountId: string): string | null {
  if (!isOpaqueAccountId(accountId)) return null;
  const storage = browserStorage();
  if (!storage) return null;
  try {
    migrateClassGDeviceData(storage);
    return storage.getItem(storageKeyFor(base, accountId));
  } catch {
    return null;
  }
}

/** Always `base::acct:<uuid>`, even when the tab is signed out. */
export function writeAccountScopedItem(base: string, accountId: string, value: string): void {
  if (!isOpaqueAccountId(accountId)) throw new Error('partition_rejected');
  const storage = browserStorage();
  if (!storage) return;
  migrateClassGDeviceData(storage);
  storage.setItem(storageKeyFor(base, accountId), value);
}

export function removeAccountScopedItem(base: string, accountId: string): void {
  if (!isOpaqueAccountId(accountId)) return;
  const storage = browserStorage();
  if (!storage) return;
  try {
    migrateClassGDeviceData(storage);
    storage.removeItem(storageKeyFor(base, accountId));
  } catch {
    // ignore
  }
}

export function removeGuestItem(base: string): void {
  const storage = browserStorage();
  if (!storage) return;
  try {
    migrateClassGDeviceData(storage);
    storage.removeItem(base);
  } catch {
    // ignore
  }
}
