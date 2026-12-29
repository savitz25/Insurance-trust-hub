'use client';

import { createBrowserSupabaseClient } from '@/lib/supabase/client';
import { activeAccountPartition } from '@/lib/my-insurance/device-partition';
import { cloudWriteDecision } from '@/lib/my-insurance/account-upload';

/**
 * Bind a signed-in write to the account that started it.
 * Rejects a missing id, a partition that moved, or a live session that is someone else.
 */
export async function bindSignedInWrite(
  expectedAccountId: string | null | undefined,
): Promise<{ ok: true; accountId: string } | { ok: false; error: string }> {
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
