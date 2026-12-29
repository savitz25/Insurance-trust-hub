import type { ResearchSessionInput, ResearchSessionRow } from '@/lib/my-insurance/types';
import { GUEST_RESEARCH_SESSIONS_KEY } from '@/lib/my-insurance/constants';
import {
  activeAccountPartition,
  readGuestItem,
  readPartitionedItem,
  writePartitionedItem,
} from '@/lib/my-insurance/device-partition';
import { ownerForNewPlan, staleAccountWrite } from '@/lib/my-insurance/plan-owner';
import { filterGuestRowsForAccountUpload } from '@/lib/my-insurance/local-merge';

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

function writeAll(rows: ResearchSessionRow[]) {
  if (typeof window === 'undefined') return;
  writePartitionedItem(GUEST_RESEARCH_SESSIONS_KEY, JSON.stringify(rows.slice(0, 40)));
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
