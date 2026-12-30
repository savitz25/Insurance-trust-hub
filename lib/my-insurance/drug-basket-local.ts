/**
 * Device mirror of the account drug basket after a successful cloud save.
 * Used so HQ can show the list immediately even if RSC cache is stale,
 * and so the tool can reload the last saved account list for edit.
 * Source of truth when signed in remains Supabase drug_baskets / drug_basket_items.
 */

import type { DrugBasketItemInput } from '@/lib/my-insurance/types';
import {
  activeAccountPartition,
  readPartitionedItem,
  removePartitionedItem,
  storageKeyFor,
  writePartitionedItem,
} from '@/lib/my-insurance/device-partition';
import { staleAccountWrite } from '@/lib/my-insurance/plan-owner';

export const ACCOUNT_DRUG_BASKET_KEY = 'ith:my-insurance-drug-basket:v1';

export type LocalAccountDrugBasket = {
  userId: string;
  basketName: string;
  items: DrugBasketItemInput[];
  updatedAt: string;
  basketId?: string;
};

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

export function saveLocalAccountDrugBasket(basket: LocalAccountDrugBasket): void {
  if (!isBrowser()) return;
  try {
    if (staleAccountWrite(basket.userId)) return;
    writePartitionedItem(ACCOUNT_DRUG_BASKET_KEY, JSON.stringify(basket));
    window.dispatchEvent(new CustomEvent('ith-my-insurance-drug-basket'));
  } catch {
    /* private mode / quota */
  }
}

export function loadLocalAccountDrugBasket(
  userId?: string | null
): LocalAccountDrugBasket | null {
  if (!isBrowser()) return null;
  try {
    const raw = userId
      ? localStorage.getItem(storageKeyFor(ACCOUNT_DRUG_BASKET_KEY, userId))
      : readPartitionedItem(ACCOUNT_DRUG_BASKET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalAccountDrugBasket;
    if (!parsed || !Array.isArray(parsed.items)) return null;
    if (userId && parsed.userId && parsed.userId !== userId) return null;
    const active = activeAccountPartition();
    if (active && parsed.userId && parsed.userId !== active) return null;
    if (staleAccountWrite(parsed.userId)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearLocalAccountDrugBasket(): void {
  if (!isBrowser()) return;
  try {
    removePartitionedItem(ACCOUNT_DRUG_BASKET_KEY);
    window.dispatchEvent(new CustomEvent('ith-my-insurance-drug-basket'));
  } catch {
    /* ignore */
  }
}
