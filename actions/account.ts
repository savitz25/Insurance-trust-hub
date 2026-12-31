'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireAuthenticatedUser } from '@/lib/my-insurance/auth';
import { markAccountPlanRelease } from '@/lib/my-insurance/account-plan-release.server';
import { countFromResult } from '@/lib/my-insurance/account-activity';
import { assertCallerId, callerOwnedRows, firstExportReadError } from '@/lib/my-insurance/account-data';
import { MY_INSURANCE_PATH } from '@/lib/my-insurance/constants';
import { cloudWriteDecision } from '@/lib/my-insurance/account-upload';
import {
  deleteLinkedConsumerAccount,
  type LinkedDeletionAdmin,
} from '@/lib/my-insurance/linking/linked-account-deletion';

function bindAccountAction(
  userId: string,
  expectedAccountId?: string | null,
): { ok: true } | { ok: false; error: string } {
  return cloudWriteDecision(userId, expectedAccountId);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function insuranceDb(): Promise<any> {
  return (await createClient()) as any;
}

export async function exportAccountDataAction(expectedAccountId?: string | null) {
  const user = await requireAuthenticatedUser();
  const userId = assertCallerId(user.id);
  const bound = bindAccountAction(userId, expectedAccountId);
  if (!bound.ok) throw new Error(bound.error);
  const supabase = await insuranceDb();

  const [
    profile,
    providers,
    baskets,
    calculators,
    comparisons,
    wallets,
    sessions,
    reviews,
  ] = await Promise.all([
    supabase.from('insurance_user_profiles').select('*').eq('id', userId).maybeSingle(),
    supabase.from('saved_providers').select('*').eq('user_id', userId),
    supabase.from('drug_baskets').select('*').eq('user_id', userId),
    supabase.from('saved_calculator_results').select('*').eq('user_id', userId),
    supabase.from('provider_comparisons').select('*').eq('user_id', userId),
    supabase.from('insurance_research_wallets').select('*').eq('user_id', userId),
    supabase.from('research_sessions').select('*').eq('user_id', userId),
    supabase.from('reviews').select('*').eq('user_id', userId),
  ]);

  const readError = firstExportReadError([
    { label: 'profile', error: profile.error },
    { label: 'providers', error: providers.error },
    { label: 'baskets', error: baskets.error },
    { label: 'calculators', error: calculators.error },
    { label: 'comparisons', error: comparisons.error },
    { label: 'wallets', error: wallets.error },
    { label: 'sessions', error: sessions.error },
    { label: 'reviews', error: reviews.error },
  ]);
  if (readError) throw readError;

  const ownedBaskets = callerOwnedRows(baskets.data ?? [], userId);
  const basketIds = ownedBaskets
    .map((row) => row.id)
    .filter((id): id is string => typeof id === 'string');
  let items: unknown[] = [];
  if (basketIds.length > 0) {
    const basketItems = await supabase.from('drug_basket_items').select('*').in('basket_id', basketIds);
    if (basketItems.error) {
      throw new Error(basketItems.error.message || 'export_read_failed:drug_basket_items');
    }
    items = (basketItems.data ?? []).filter((row: { basket_id?: string }) =>
      typeof row.basket_id === 'string' && basketIds.includes(row.basket_id),
    );
  }

  const ownedComparisons = callerOwnedRows(comparisons.data ?? [], userId);
  const comparisonIds = ownedComparisons
    .map((row) => row.id)
    .filter((id): id is string => typeof id === 'string');
  let comparisonItems: unknown[] = [];
  if (comparisonIds.length > 0) {
    const comparisonItemRows = await supabase
      .from('provider_comparison_items')
      .select('*')
      .in('comparison_id', comparisonIds);
    if (comparisonItemRows.error) {
      throw new Error(comparisonItemRows.error.message || 'export_read_failed:provider_comparison_items');
    }
    comparisonItems = (comparisonItemRows.data ?? []).filter((row: { comparison_id?: string }) =>
      typeof row.comparison_id === 'string' && comparisonIds.includes(row.comparison_id),
    );
  }

  return {
    exportedAt: new Date().toISOString(),
    email: user.email,
    profile: profile.data && profile.data.id === userId ? profile.data : null,
    savedProviders: callerOwnedRows(providers.data ?? [], userId),
    drugBaskets: callerOwnedRows(baskets.data ?? [], userId),
    drugBasketItems: items,
    savedCalculatorResults: callerOwnedRows(calculators.data ?? [], userId),
    providerComparisons: ownedComparisons,
    providerComparisonItems: comparisonItems,
    insuranceResearchWallets: callerOwnedRows(wallets.data ?? [], userId),
    researchSessions: callerOwnedRows(sessions.data ?? [], userId),
    reviews: callerOwnedRows(reviews.data ?? [], userId),
  };
}

export async function deleteAccountAction(expectedAccountId?: string | null) {
  const user = await requireAuthenticatedUser();
  const userId = assertCallerId(user.id);
  const bound = bindAccountAction(userId, expectedAccountId);
  if (!bound.ok) throw new Error(bound.error);
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    throw new Error('Account deletion unavailable');
  }

  // Saved-row FKs on auth.users cascade. The specialist-identity FK does not:
  // consumer_identity_links.insurance_user_id is ON DELETE RESTRICT and must stay
  // that way. deleteLinkedConsumerAccount tombstones the link before deleteUser.
  // SQL drafts supabase/drafts/ins-ask-linking-*-NOT-APPLIED.sql must be applied
  // before this PR merges. This file does not apply them.
  await deleteLinkedConsumerAccount(
    admin as unknown as LinkedDeletionAdmin,
    userId,
    new Date().toISOString(),
  );

  const supabase = await createClient();
  await supabase.auth.signOut();
  await markAccountPlanRelease();
  revalidatePath(MY_INSURANCE_PATH);
  return { deleted: true };
}

export async function getInsuranceAccountCountsAction(
  expectedAccountId?: string | null,
) {
  const user = await requireAuthenticatedUser();
  const userId = assertCallerId(user.id);
  const bound = bindAccountAction(userId, expectedAccountId);
  if (!bound.ok) throw new Error(bound.error);
  const supabase = await insuranceDb();

  const [providers, baskets, calculators, comparisons, sessions, wallets, reviews] = await Promise.all([
    supabase.from('saved_providers').select('id', { count: 'exact', head: true }).eq('user_id', userId),
    supabase.from('drug_baskets').select('id', { count: 'exact', head: true }).eq('user_id', userId),
    supabase.from('saved_calculator_results').select('id', { count: 'exact', head: true }).eq('user_id', userId),
    supabase.from('provider_comparisons').select('id', { count: 'exact', head: true }).eq('user_id', userId),
    supabase.from('research_sessions').select('id', { count: 'exact', head: true }).eq('user_id', userId),
    supabase.from('insurance_research_wallets').select('user_id', { count: 'exact', head: true }).eq('user_id', userId),
    supabase.from('reviews').select('id', { count: 'exact', head: true }).eq('user_id', userId),
  ]);

  return {
    providers: countFromResult(providers),
    baskets: countFromResult(baskets),
    calculators: countFromResult(calculators),
    comparisons: countFromResult(comparisons),
    sessions: countFromResult(sessions),
    wallets: countFromResult(wallets),
    reviews: countFromResult(reviews),
  };
}
