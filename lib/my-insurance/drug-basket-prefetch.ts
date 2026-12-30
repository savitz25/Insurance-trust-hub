import { getDrugBasketAction } from '@/actions/my-insurance';

type BasketResult = Awaited<ReturnType<typeof getDrugBasketAction>>;

let inflight: { accountId: string; promise: Promise<BasketResult> } | null = null;

/** Prefetch is a no-op so a later page load always reads the current cloud list. */
export function prefetchSignedInDrugBasket(_accountId: string): Promise<BasketResult> {
  inflight = null;
  return Promise.resolve({ ok: false, error: 'prefetch unused' });
}

export function takeDrugBasketPrefetch(_accountId: string): Promise<BasketResult> {
  inflight = null;
  return getDrugBasketAction();
}

export function clearDrugBasketPrefetch(accountId?: string | null): void {
  if (!accountId || inflight?.accountId === accountId) inflight = null;
}
