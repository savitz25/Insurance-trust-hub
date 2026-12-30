/**
 * Retry-safe guest import without a new database column.
 * Insurance does not require import_attempt_id. Attempt identity is the
 * durable device id plus a generated attempt name.
 */

import { activeAccountPartition, storageKeyFor } from '@/lib/my-insurance/device-partition';

export const LEGACY_PROVIDER_IMPORT_NAME = 'Imported from this device';

const ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ImportPlan =
  | { action: 'reuse'; rowId: string }
  | { action: 'insert'; name: string }
  | { action: 'conflict' }
  | { action: 'incomplete' }
  | { action: 'rejected' };

export function isImportAttemptId(value: string): boolean {
  return ATTEMPT_ID.test(value);
}

export const IMPORT_ATTEMPT_STORAGE_KEY = 'ith-guest-import-attempts-v1';

export function activeImportAttemptStorageKey(): string {
  const account = activeAccountPartition();
  return account ? storageKeyFor(IMPORT_ATTEMPT_STORAGE_KEY, account) : IMPORT_ATTEMPT_STORAGE_KEY;
}

export type AttemptStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export function deviceImportFingerprint(input: {
  providerSlugs?: readonly string[] | null;
}): string {
  return JSON.stringify([...(input.providerSlugs ?? [])].map((s) => s.trim()).filter(Boolean).sort());
}

/**
 * One browser profile shares this id across tabs. A lost response keeps the id.
 * Success removes it. A conflict before any commit removes it.
 */
export function durableImportAttemptId(
  storage: AttemptStorage,
  fingerprint: string,
  createId: () => string,
): string | null {
  const map = readAttemptMap(storage);
  const existing = map[fingerprint];
  if (existing && isImportAttemptId(existing)) return existing;
  const created = createId();
  if (!isImportAttemptId(created)) return null;
  map[fingerprint] = created;
  storage.setItem(activeImportAttemptStorageKey(), JSON.stringify(map));
  return created;
}

export function clearDurableImportAttempt(storage: AttemptStorage, fingerprint: string) {
  const map = readAttemptMap(storage);
  delete map[fingerprint];
  delete map[doneKey(fingerprint)];
  storage.setItem(activeImportAttemptStorageKey(), JSON.stringify(map));
}

export function importAttemptCompleted(storage: AttemptStorage, fingerprint: string): boolean {
  return readAttemptMap(storage)[doneKey(fingerprint)] === '1';
}

export function markImportAttemptCompleted(storage: AttemptStorage, fingerprint: string): void {
  const map = readAttemptMap(storage);
  map[doneKey(fingerprint)] = '1';
  storage.setItem(activeImportAttemptStorageKey(), JSON.stringify(map));
}

export function providerSlugFingerprint(accountId: string, slug: string): string {
  return `${accountId}:provider:${slug}`;
}

export function providerInstanceFingerprint(
  accountId: string,
  row: { providerSlug: string; id?: string; savedAt?: string },
): string {
  return `${accountId}:provider:${row.providerSlug}::${row.id || row.savedAt || 'row'}`;
}

export function calculatorIdFingerprint(accountId: string, snapshotId: string): string {
  return `${accountId}:calc:${snapshotId}`;
}

export function sessionHrefFingerprint(accountId: string, resumeHref: string): string {
  return `${accountId}:session:${resumeHref}`;
}

function providerUnsaveKey(accountId: string, slug: string): string {
  return `${accountId}:provider-unsave:${slug}`;
}

/** Remember when this agency was unsaved so an older leftover copy stays deleted. */
export function markProviderUnsaved(
  storage: AttemptStorage,
  accountId: string,
  slug: string,
  unsavedAt = new Date().toISOString(),
): void {
  clearDurableImportAttempt(storage, providerSlugFingerprint(accountId, slug));
  const map = readAttemptMap(storage);
  map[providerUnsaveKey(accountId, slug)] = unsavedAt;
  storage.setItem(activeImportAttemptStorageKey(), JSON.stringify(map));
}

export function providerUnsavedAt(
  storage: AttemptStorage,
  accountId: string,
  slug: string,
): string | null {
  const value = readAttemptMap(storage)[providerUnsaveKey(accountId, slug)];
  return typeof value === 'string' && value ? value : null;
}

/** Older leftover rows stay deleted. A later guest save (newer savedAt) may import. */
export function providerBlockedByUnsave(
  storage: AttemptStorage,
  accountId: string,
  row: { providerSlug: string; savedAt?: string },
): boolean {
  const unsavedAt = providerUnsavedAt(storage, accountId, row.providerSlug);
  if (!unsavedAt) return false;
  const savedAt = row.savedAt || '';
  if (!savedAt) return true;
  return savedAt < unsavedAt;
}

function doneKey(fingerprint: string): string {
  return `${fingerprint}::done`;
}

function readAttemptMap(storage: AttemptStorage): Record<string, string> {
  try {
    const raw = storage.getItem(activeImportAttemptStorageKey());
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function providerAttemptName(attemptId: string): string {
  return `${LEGACY_PROVIDER_IMPORT_NAME} (attempt:${attemptId})`;
}

export function isAttemptImportName(name: string): boolean {
  return name.startsWith(`${LEGACY_PROVIDER_IMPORT_NAME} (attempt:`);
}

/**
 * A row belongs to this owner and this attempt.
 * Without import_attempt_id, the generated attempt name is the identity.
 */
export function ownsImportCandidate(
  row: { userId: string; name: string; attemptId?: string | null },
  scope: { userId: string; attemptId: string; attemptName: string; columnPresent: boolean },
): boolean {
  if (row.userId !== scope.userId) return false;
  if (!scope.columnPresent) return row.name === scope.attemptName;
  const storedAttempt = row.attemptId ?? null;
  return storedAttempt === scope.attemptId || (storedAttempt === null && row.name === scope.attemptName);
}

export function planNamedImport(
  rows: Array<{ id: string; name: string; userId: string; attemptId?: string | null }>,
  attemptId: string,
  userId: string,
  limit = 1000,
): ImportPlan {
  if (!isImportAttemptId(attemptId)) return { action: 'rejected' };
  const attemptName = providerAttemptName(attemptId);
  const matches = rows.filter((row) =>
    ownsImportCandidate(row, {
      userId,
      attemptId,
      attemptName,
      columnPresent: false,
    }),
  );
  if (matches.length > 1) return { action: 'conflict' };
  if (rows.length >= limit) return { action: 'incomplete' };
  if (matches.length === 1) return { action: 'reuse', rowId: matches[0].id };
  return { action: 'insert', name: attemptName };
}
