'use client';

import { createBrowserSupabaseClient } from '@/lib/supabase/client';
import { activeAccountPartition } from '@/lib/my-insurance/device-partition';
import {
  accountFlightApplies,
  cloudWriteDecision,
  type AccountFlight,
} from '@/lib/my-insurance/account-upload';

export type BoundAccountWrite =
  | { ok: true; accountId: string }
  | { ok: false; error: string };

/**
 * Bind a signed-in write to the account that started it.
 * Rejects a missing id, a partition that moved, or a live session that is someone else.
 */
export async function bindSignedInWrite(
  expectedAccountId: string | null | undefined,
): Promise<BoundAccountWrite> {
  const partition = activeAccountPartition();
  const againstPartition = cloudWriteDecision(partition, expectedAccountId);
  if (!againstPartition.ok) return againstPartition;

  const supabase = createBrowserSupabaseClient();
  if (!supabase) {
    return { ok: false, error: 'Sign in required' };
  }
  const { data } = await supabase.auth.getUser();
  const sessionId = data.user?.id ?? null;
  const againstSession = cloudWriteDecision(sessionId, expectedAccountId);
  if (!againstSession.ok) return againstSession;
  return { ok: true, accountId: expectedAccountId as string };
}

/** Recheck the starting account and epoch after the live session bind. */
export function bindStillApplies(
  started: AccountFlight,
  bound: BoundAccountWrite,
): bound is { ok: true; accountId: string } {
  return (
    bound.ok &&
    accountFlightApplies(started) &&
    started.accountId === bound.accountId
  );
}

export async function bindSignedInWriteForFlight(
  started: AccountFlight,
  expectedAccountId?: string | null,
): Promise<BoundAccountWrite> {
  const bound = await bindSignedInWrite(expectedAccountId ?? started.accountId);
  if (!bindStillApplies(started, bound)) {
    return bound.ok ? { ok: false, error: 'account_mismatch' } : bound;
  }
  return bound;
}
