import { isOpaqueAccountId } from '@/lib/my-insurance/device-partition';

/** Tables export/delete cover. Insurance has no identity tables. */
export const ACCOUNT_OWNED_TABLES = [
  'saved_providers',
  'drug_baskets',
  'drug_basket_items',
  'saved_calculator_results',
  'provider_comparisons',
  'provider_comparison_items',
  'insurance_research_wallets',
  'research_sessions',
  'insurance_user_profiles',
  'reviews',
] as const;

export type AccountOwnedTable = (typeof ACCOUNT_OWNED_TABLES)[number];

export function callerOwnedRows<T extends { user_id?: string | null; id?: string | null }>(
  rows: readonly T[],
  callerId: string,
  idIsUserId = false,
): T[] {
  if (!isOpaqueAccountId(callerId)) return [];
  return rows.filter((row) => {
    if (idIsUserId) return row.id === callerId;
    return row.user_id === callerId;
  });
}

export function assertCallerId(userId: string): string {
  if (!isOpaqueAccountId(userId)) throw new Error('account_id_rejected');
  return userId;
}

export function firstExportReadError(
  reads: Array<{ label: string; error?: { message?: string } | null }>,
): Error | null {
  for (const read of reads) {
    if (read.error) {
      return new Error(read.error.message || `export_read_failed:${read.label}`);
    }
  }
  return null;
}
