import type { ResearchSessionInput, ResearchSessionRow } from '@/lib/my-insurance/types';
import { GUEST_RESEARCH_SESSIONS_KEY } from '@/lib/my-insurance/constants';
import { loadAccountOverflow, pullOverflowRows, pushAccountOverflow } from '@/lib/my-insurance/account-overflow';
import {
  activeAccountPartition,
  isOpaqueAccountId,
  readGuestItem,
  readPartitionedItem,
  removeGuestItem,
  writeGuestItem,
  writePartitionedItem,
} from '@/lib/my-insurance/device-partition';
import { ownerForNewPlan, staleAccountWrite } from '@/lib/my-insurance/plan-owner';
import {
  filterGuestRowsForAccountUpload,
  guestRowEligibleForAccountUpload,
} from '@/lib/my-insurance/local-merge';

function readAll(): ResearchSessionRow[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = readPartitionedItem(GUEST_RESEARCH_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ResearchSessionRow[];
    return Array.isArray(parsed)
      ? parsed.filter((row) => !staleAccountWrite(row.user_id ?? (row as { owner?: unknown }).owner))
      : [];
  } catch {
    return [];
  }
}

export const SESSION_DEVICE_CAP = 40;

function writeAll(rows: ResearchSessionRow[]) {
  if (typeof window === 'undefined') return;
  const accountId = activeAccountPartition();
  if (isOpaqueAccountId(accountId) && rows.length > SESSION_DEVICE_CAP) {
    pushAccountOverflow(accountId, { sessions: rows.slice(SESSION_DEVICE_CAP) });
  }
  let next = rows.slice(0, SESSION_DEVICE_CAP);
  if (isOpaqueAccountId(accountId) && next.length < SESSION_DEVICE_CAP) {
    const extra = pullOverflowRows<ResearchSessionRow>(
      accountId,
      'sessions',
      SESSION_DEVICE_CAP - next.length,
      (row) => row.resumeHref || row.id,
      new Set(next.map((row) => row.resumeHref || row.id)),
    );
    if (extra.length > 0) next = [...next, ...extra];
  }
  writePartitionedItem(GUEST_RESEARCH_SESSIONS_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent('ith-research-sessions'));
}

export function listGuestResearchSessions(): ResearchSessionRow[] {
  return readAll().sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function saveGuestResearchSession(input: ResearchSessionInput): ResearchSessionRow {
  const now = new Date().toISOString();
  const owner = ownerForNewPlan();
  const row: ResearchSessionRow = {
    ...input,
    id: `guest-session-${crypto.randomUUID?.() ?? Date.now()}`,
    created_at: now,
    updated_at: now,
    user_id: owner && owner !== 'guest' ? owner : undefined,
    owner,
  };
  writeAll([row, ...readAll().filter((r) => r.resumeHref !== input.resumeHref)]);
  return row;
}

export function removeGuestResearchSession(id: string): void {
  writeAll(readAll().filter((r) => r.id !== id));
}

function listBaseGuestResearchSessions(): ResearchSessionRow[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = readGuestItem(GUEST_RESEARCH_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ResearchSessionRow[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function guestSessionsForMerge(): ResearchSessionInput[] {
  const current = listGuestResearchSessions();
  const accountId = activeAccountPartition();
  let rows = current;
  if (accountId) {
    const byId = new Map<string, ResearchSessionRow>();
    for (const row of current) byId.set(row.id, row);
    for (const row of listBaseGuestResearchSessions()) {
      if (!byId.has(row.id)) byId.set(row.id, row);
    }
    rows = filterGuestRowsForAccountUpload(
      Array.from(byId.values()).map((row) => ({
        ...row,
        owner: row.owner ?? row.user_id,
      })),
      accountId,
    );
    const overflowSessions = loadAccountOverflow(accountId).sessions as ResearchSessionRow[];
    const seen = new Set(rows.map((row) => row.resumeHref || row.id));
    for (const row of overflowSessions) {
      const key = row.resumeHref || row.id;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      rows.push({ ...row, owner: row.owner ?? accountId });
    }
  }
  return rows.map(
    ({
      title,
      source,
      providerSlug,
      providerName,
      hubPath,
      directoryHref,
      marketplaceZip,
      plannerHref,
      resumeHref,
      note,
    }) => ({
      title,
      source,
      providerSlug,
      providerName,
      hubPath,
      directoryHref,
      marketplaceZip,
      plannerHref,
      resumeHref,
      note,
    })
  );
}

export function claimImportedGuestSessions(accountId: string): void {
  if (typeof window === 'undefined' || !isOpaqueAccountId(accountId)) return;
  try {
    const guest = listBaseGuestResearchSessions();
    const claimed = guest.filter((row) =>
      guestRowEligibleForAccountUpload(
        { owner: row.owner ?? row.user_id },
        accountId,
      ),
    );
    if (claimed.length === 0) return;
    const current = readAll();
    const byHref = new Map(current.map((row) => [row.resumeHref, row]));
    for (const row of claimed) {
      if (byHref.has(row.resumeHref) || byHref.size < SESSION_DEVICE_CAP) {
        byHref.set(row.resumeHref, { ...row, owner: accountId, user_id: accountId });
      }
    }
    writeAll([...byHref.values()]);

    const confirmed = new Set(readAll().map((row) => row.resumeHref));
    const leftover = claimed
      .filter((row) => !confirmed.has(row.resumeHref))
      .map((row) => ({ ...row, owner: accountId, user_id: accountId }));
    if (leftover.length > 0) pushAccountOverflow(accountId, { sessions: leftover });
    const remain = guest.filter(
      (row) =>
        !guestRowEligibleForAccountUpload(
          { owner: row.owner ?? row.user_id },
          accountId,
        ),
    );
    if (remain.length === 0) removeGuestItem(GUEST_RESEARCH_SESSIONS_KEY);
    else writeGuestItem(GUEST_RESEARCH_SESSIONS_KEY, JSON.stringify(remain));
  } catch {
    /* guest sessions stay on the device */
  }
}
