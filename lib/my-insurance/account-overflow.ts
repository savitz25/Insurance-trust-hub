/**
 * Rows that do not fit an account list live here — never on a shared guest key.
 * Key is always ith-account-overflow-v1::acct:<uuid>.
 */

import {
  ACCOUNT_OVERFLOW_KEY,
  isOpaqueAccountId,
  readAccountScopedItem,
  removeAccountScopedItem,
  writeAccountScopedItem,
} from '@/lib/my-insurance/device-partition';

export type AccountOverflow = {
  providers: unknown[];
  shortlist: unknown[];
  snapshots: unknown[];
  sessions: unknown[];
  plans: unknown[];
  walletPlans: unknown[];
  walletDoctors: unknown[];
  walletDrugs: unknown[];
  walletNotes: string;
  prescriptions: unknown[];
};

export type OverflowPatch = {
  providers?: unknown[];
  shortlist?: unknown[];
  snapshots?: unknown[];
  sessions?: unknown[];
  plans?: unknown[];
  walletPlans?: unknown[];
  walletDoctors?: unknown[];
  walletDrugs?: unknown[];
  walletNotes?: string;
  prescriptions?: unknown[];
};

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function emptyAccountOverflow(): AccountOverflow {
  return {
    providers: [],
    shortlist: [],
    snapshots: [],
    sessions: [],
    plans: [],
    walletPlans: [],
    walletDoctors: [],
    walletDrugs: [],
    walletNotes: '',
    prescriptions: [],
  };
}

export function loadAccountOverflow(accountId: string): AccountOverflow {
  if (typeof window === 'undefined' || !isOpaqueAccountId(accountId)) return emptyAccountOverflow();
  try {
    const raw = readAccountScopedItem(ACCOUNT_OVERFLOW_KEY, accountId);
    if (!raw) return emptyAccountOverflow();
    const parsed = JSON.parse(raw) as Partial<AccountOverflow>;
    if (!parsed || typeof parsed !== 'object') return emptyAccountOverflow();
    return {
      providers: asArray(parsed.providers),
      shortlist: asArray(parsed.shortlist),
      snapshots: asArray(parsed.snapshots),
      sessions: asArray(parsed.sessions),
      plans: asArray(parsed.plans),
      walletPlans: asArray(parsed.walletPlans),
      walletDoctors: asArray(parsed.walletDoctors),
      walletDrugs: asArray(parsed.walletDrugs),
      walletNotes: typeof parsed.walletNotes === 'string' ? parsed.walletNotes : '',
      prescriptions: asArray(parsed.prescriptions),
    };
  } catch {
    return emptyAccountOverflow();
  }
}

export function saveAccountOverflow(accountId: string, next: AccountOverflow): void {
  if (typeof window === 'undefined' || !isOpaqueAccountId(accountId)) return;
  const empty =
    next.providers.length === 0 &&
    next.shortlist.length === 0 &&
    next.snapshots.length === 0 &&
    next.sessions.length === 0 &&
    next.plans.length === 0 &&
    next.walletPlans.length === 0 &&
    next.walletDoctors.length === 0 &&
    next.walletDrugs.length === 0 &&
    !next.walletNotes &&
    next.prescriptions.length === 0;
  if (empty) {
    removeAccountScopedItem(ACCOUNT_OVERFLOW_KEY, accountId);
    return;
  }
  writeAccountScopedItem(ACCOUNT_OVERFLOW_KEY, accountId, JSON.stringify(next));
}

function mergeByIdentity<T>(existing: T[], extra: T[], identity: (row: T) => string): T[] {
  const seen = new Set(existing.map(identity));
  const next = [...existing];
  for (const row of extra) {
    const key = identity(row);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    next.push(row);
  }
  return next;
}

function rowIdentity(row: unknown, keys: string[]): string {
  if (!row || typeof row !== 'object') return JSON.stringify(row);
  const rec = row as Record<string, unknown>;
  for (const key of keys) {
    if (typeof rec[key] === 'string' && rec[key]) return String(rec[key]);
  }
  if (typeof rec.planYear === 'number' && typeof rec.planId === 'string') {
    return `${rec.planYear}:${rec.planId}`;
  }
  return JSON.stringify(row);
}

/** After a cloud wallet merge, keep only rows that did not fit. */
export function replaceWalletOverflow(
  accountId: string,
  leftover: {
    plans?: unknown[];
    doctors?: unknown[];
    drugs?: unknown[];
    notes?: string;
  },
): void {
  if (!isOpaqueAccountId(accountId)) return;
  const current = loadAccountOverflow(accountId);
  saveAccountOverflow(accountId, {
    ...current,
    walletPlans: leftover.plans ?? [],
    walletDoctors: leftover.doctors ?? [],
    walletDrugs: leftover.drugs ?? [],
    walletNotes: leftover.notes || '',
  });
}

export function pushAccountOverflow(accountId: string, patch: OverflowPatch): void {
  if (!isOpaqueAccountId(accountId)) return;
  const current = loadAccountOverflow(accountId);
  const next: AccountOverflow = {
    providers: mergeByIdentity(current.providers, patch.providers ?? [], (row) =>
      rowIdentity(row, ['providerSlug', 'id']),
    ),
    shortlist: mergeByIdentity(current.shortlist, patch.shortlist ?? [], (row) =>
      rowIdentity(row, ['providerSlug', 'id']),
    ),
    snapshots: mergeByIdentity(current.snapshots, patch.snapshots ?? [], (row) =>
      rowIdentity(row, ['id']),
    ),
    sessions: mergeByIdentity(current.sessions, patch.sessions ?? [], (row) =>
      rowIdentity(row, ['resumeHref', 'id']),
    ),
    plans: mergeByIdentity(current.plans, patch.plans ?? [], (row) =>
      rowIdentity(row, ['id']),
    ),
    walletPlans: mergeByIdentity(current.walletPlans, patch.walletPlans ?? [], (row) =>
      rowIdentity(row, ['id']),
    ),
    walletDoctors: mergeByIdentity(current.walletDoctors, patch.walletDoctors ?? [], (row) =>
      rowIdentity(row, ['npi', 'id']),
    ),
    walletDrugs: mergeByIdentity(current.walletDrugs, patch.walletDrugs ?? [], (row) =>
      rowIdentity(row, ['rxcui', 'id']),
    ),
    walletNotes: current.walletNotes,
    prescriptions: mergeByIdentity(current.prescriptions, patch.prescriptions ?? [], (row) =>
      rowIdentity(row, ['id']),
    ),
  };
  if (patch.walletNotes) {
    if (!next.walletNotes) next.walletNotes = patch.walletNotes;
    else if (!next.walletNotes.includes(patch.walletNotes)) {
      next.walletNotes = `${next.walletNotes}\n${patch.walletNotes}`;
    }
  }
  saveAccountOverflow(accountId, next);
}

export function pullOverflowRows<T>(
  accountId: string,
  field: Exclude<keyof AccountOverflow, 'walletNotes'>,
  room: number,
  identity: (row: T) => string,
  existingIdentities: Set<string>,
): T[] {
  if (room <= 0 || !isOpaqueAccountId(accountId)) return [];
  const current = loadAccountOverflow(accountId);
  const source = current[field] as T[];
  const taken: T[] = [];
  const remain: T[] = [];
  for (const row of source) {
    const key = identity(row);
    if (existingIdentities.has(key)) continue;
    if (taken.length < room) {
      taken.push(row);
      existingIdentities.add(key);
      continue;
    }
    remain.push(row);
  }
  if (taken.length === 0) return [];
  saveAccountOverflow(accountId, { ...current, [field]: remain });
  return taken;
}

export function pullOverflowNotes(accountId: string, room: number): string {
  if (room <= 0 || !isOpaqueAccountId(accountId)) return '';
  const current = loadAccountOverflow(accountId);
  if (!current.walletNotes) return '';
  const chunk = current.walletNotes.slice(0, room);
  const rest = current.walletNotes.slice(chunk.length).replace(/^\n/, '');
  saveAccountOverflow(accountId, { ...current, walletNotes: rest });
  return chunk;
}

export { ACCOUNT_OVERFLOW_KEY };
