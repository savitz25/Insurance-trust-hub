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
