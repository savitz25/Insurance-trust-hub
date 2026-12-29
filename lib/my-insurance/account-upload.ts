import { activeAccountPartition } from '@/lib/my-insurance/device-partition';
import { readAccountEpoch } from '@/lib/my-insurance/plan-owner';

/**
 * Automatic cloud upload rules. The signed-in user id still comes only from
 * the server session. Callers pass the account they believe is signed in.
 */

export function cloudListMatchesTab(
  tabAccountId: string | null,
  listedForAccountId: string | null | undefined,
): boolean {
  return Boolean(listedForAccountId) && listedForAccountId === tabAccountId;
}

/** Read the signed-in account when the cloud list arrives, not when the request started. */
export function welcomeCloudListApplies(listedForAccountId: string | null | undefined): boolean {
  return cloudListMatchesTab(activeAccountPartition(), listedForAccountId);
}

export function cloudWriteDecision(
  sessionUserId: string | null,
  expectedAccountId: string | null | undefined,
): { ok: true } | { ok: false; error: string } {
  if (!sessionUserId) return { ok: false, error: 'Sign in required' };
  if (!expectedAccountId || expectedAccountId !== sessionUserId) {
    return { ok: false, error: 'account_mismatch' };
  }
  return { ok: true };
}

export function uploadStopped(
  expectedAccountId: string | null,
  currentAccountId: string | null,
): boolean {
  return expectedAccountId !== currentAccountId;
}

export type AccountFlight = {
  accountId: string | null;
  epoch: string;
};

export function captureAccountFlight(): AccountFlight {
  return {
    accountId: activeAccountPartition(),
    epoch: readAccountEpoch(),
  };
}

/** Abort in-flight work when the tab's account or epoch changed. */
export function accountFlightApplies(started: AccountFlight): boolean {
  return activeAccountPartition() === started.accountId && readAccountEpoch() === started.epoch;
}

/** Drop a cloud read when the server's account is missing or not the tab that started it. */
export function cloudReadMatchesTab(
  started: AccountFlight,
  listedAccountId: string | null | undefined,
): boolean {
  if (!accountFlightApplies(started) || !started.accountId) return false;
  if (!listedAccountId || listedAccountId !== started.accountId) return false;
  return welcomeCloudListApplies(started.accountId);
}

export function normalizeCloudSlugList(
  result: unknown,
): { accountId?: string | null; slugs: string[] } {
  if (Array.isArray(result)) {
    return { slugs: result.filter((value): value is string => typeof value === 'string') };
  }
  if (result && typeof result === 'object') {
    const row = result as { accountId?: unknown; slugs?: unknown };
    const slugs = Array.isArray(row.slugs)
      ? row.slugs.filter((value): value is string => typeof value === 'string')
      : [];
    const accountId = typeof row.accountId === 'string' ? row.accountId : null;
    return { accountId, slugs };
  }
  return { slugs: [] };
}
