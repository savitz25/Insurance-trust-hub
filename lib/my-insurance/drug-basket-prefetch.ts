import { getDrugBasketAction } from '@/actions/my-insurance';

type BasketResult = Awaited<ReturnType<typeof getDrugBasketAction>>;

let inflight: { accountId: string; promise: Promise<BasketResult> } | null = null;

/** Queue the cloud list first so the prescription page does not wait behind guest import. */
export function prefetchSignedInDrugBasket(accountId: string): Promise<BasketResult> {
  if (inflight?.accountId === accountId) return inflight.promise;
  inflight = { accountId, promise: getDrugBasketAction() };
  return inflight.promise;
}

export function takeDrugBasketPrefetch(accountId: string): Promise<BasketResult> {
  const promise =
    inflight?.accountId === accountId
      ? inflight.promise
      : prefetchSignedInDrugBasket(accountId);
  inflight = null;
  return promise;
}

export function clearDrugBasketPrefetch(accountId?: string | null): void {
  if (!accountId || inflight?.accountId === accountId) inflight = null;
}
