'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Download,
  GitCompare,
  LogIn,
  LogOut,
  Mail,
  MessageSquare,
  Pill,
  Star,
  Trash2,
} from 'lucide-react';
import type {
  DrugBasketWithItems,
  MyInsuranceDashboardData,
} from '@/lib/my-insurance/types';
import {
  COMPARE_PATH,
  DRUG_BASKET_PATH,
} from '@/lib/my-insurance/constants';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useMyInsurance } from '@/components/my-insurance/my-insurance-provider';
import {
  deleteComparisonAction,
  deleteDrugBasketAction,
  deleteMyReviewAction,
  emailDrugBasketAction,
  getDrugBasketAction,
  removeDrugBasketItemAction,
  signOutAction,
} from '@/actions/my-insurance';
import { deleteAccountAction, exportAccountDataAction } from '@/actions/account';
import {
  clearLocalAccountDrugBasket,
  loadLocalAccountDrugBasket,
} from '@/lib/my-insurance/drug-basket-local';
import { clearDrugBasketPrefetch } from '@/lib/my-insurance/drug-basket-prefetch';
import { dashboardDataChoice } from '@/lib/my-insurance/dashboard-viewer';
import { clearAccountPartition } from '@/lib/my-insurance/device-partition';
import { handleInsuranceAuthIdentity } from '@/lib/my-insurance/account-tab';
import { captureAccountFlight, cloudReadMatchesTab } from '@/lib/my-insurance/account-upload';
import { bindSignedInWriteForFlight } from '@/lib/my-insurance/account-write-bind';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { GuestInsuranceHq } from '@/components/my-insurance/guest-insurance-hq';
import { ResearchWalletPanel } from '@/components/my-insurance/research-wallet-panel';
import { SavedResearchPanel } from '@/components/my-insurance/saved-research-panel';
import { ResearchSessionsPanel } from '@/components/my-insurance/research-sessions-panel';
import { FreshnessAttention } from '@/components/my-insurance/freshness-attention';

type Props = {
  initial: MyInsuranceDashboardData | null;
};

/**
 * Single HQ surface for guest + signed-in:
 * GuestInsuranceHq always owns plan/shortlist/compare chips (local store).
 * Signed-in adds identity + optional cloud extras (never replaces local with empty).
 */
export function MyInsuranceDashboard({ initial }: Props) {
  const { user, loading, openAuth, signOutLocal } = useMyInsurance();
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const previousUserId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    setData(initial);
  }, [initial]);

  const viewer = dashboardDataChoice({
    dataUserId: data?.userId ?? null,
    userId: user?.id ?? null,
    demo: false,
    initialDataUserId: initial?.userId ?? null,
    previousUserId: previousUserId.current,
  });

  useEffect(() => {
    if (viewer.clearSelection) {
      setData(null);
      setConfirmDelete(false);
    }
    previousUserId.current = user?.id ?? null;
  }, [user?.id, viewer.clearSelection]);

  const cloudData = viewer.showUserId ? data : null;

  // Once per signed-in user on this mount: merge so SSR empty cloud cannot hide local.
  const syncedUserId = useRef<string | null>(null);
  useEffect(() => {
    if (loading) return;
    if (!user) {
      syncedUserId.current = null;
      return;
    }
    if (syncedUserId.current === user.id) return;
    syncedUserId.current = user.id;
    void router.refresh();
  }, [loading, user?.id, router]);

  const handleExport = async () => {
    const shownAccountId = user?.id ?? null;
    setExporting(true);
    try {
      const started = captureAccountFlight();
      const bound = await bindSignedInWriteForFlight(started, shownAccountId);
      if (!bound.ok) {
        toast.error('Export failed');
        return;
      }
      const exported = await exportAccountDataAction(bound.accountId);
      const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `insurance-trust-hub-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Data downloaded');
    } catch {
      toast.error('Export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    const shownAccountId = user?.id ?? null;
    setDeleting(true);
    try {
      const started = captureAccountFlight();
      const bound = await bindSignedInWriteForFlight(started, shownAccountId);
      if (!bound.ok) {
        toast.error('Could not delete account');
        setDeleting(false);
        setConfirmDelete(false);
        return;
      }
      await deleteAccountAction(bound.accountId);
      try {
        clearAccountPartition(localStorage, bound.accountId);
      } catch {
        // A non-uuid id is not a device partition. The account delete already finished.
      }
      handleInsuranceAuthIdentity(null);
      toast.success('Account deleted');
      window.location.assign('/my-insurance');
    } catch {
      toast.error('Could not delete account');
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  if (loading) {
    return (
      <div className="animate-pulse rounded-2xl border bg-slate-50 p-10 text-center text-sm text-slate-500">
        Loading Insurance HQ...
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Account strip */}
      {user ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-[#E0F2FE] bg-white px-4 py-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div data-ph-mask>
            <p className="text-sm text-slate-600">
              Signed in as <span className="font-medium text-slate-900">{user.email}</span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Research workspace only — tools still work without signing in. Guest saves on this
              device stay when you sign out.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              disabled={exporting || deleting}
              onClick={() => void handleExport()}
            >
              <Download className="h-4 w-4" />
              {exporting ? 'Exporting…' : 'Export'}
            </Button>
            {confirmDelete ? (
              <>
                <Button
                  variant="destructive"
                  size="sm"
                  className="gap-2"
                  disabled={deleting}
                  onClick={() => void handleDeleteAccount()}
                >
                  <Trash2 className="h-4 w-4" />
                  {deleting ? 'Deleting…' : 'Permanently delete'}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={deleting}
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </Button>
              </>
            ) : (
              <Button
                variant="outline"
                size="sm"
                className="gap-2 text-rose-700"
                disabled={deleting}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="h-4 w-4" />
                Delete account
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={async () => {
                await signOutLocal();
                await signOutAction();
                toast.message('Signed out — guest research stays on this device');
                router.refresh();
              }}
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </Button>
          </div>
        </div>
      ) : (
        <Card className="border-[#0284C7]/30 bg-[#E0F2FE]/40 shadow-none">
          <CardContent className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-slate-900">My TrustHub is your account</p>
              <p className="mt-1 text-sm text-slate-600">
                This page is the My Insurance specialist workspace. Saves stay on this device.
                Sync to My TrustHub is off. Contents are not sold as leads.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button className="gap-2 bg-[#0284C7] hover:bg-[#1E3A8A]" asChild>
                <Link href="/my-trusthub">My TrustHub</Link>
              </Button>
              <Button
                variant="outline"
                className="gap-2"
                onClick={() => openAuth({ redirectPath: '/my-insurance' })}
              >
                <LogIn className="h-4 w-4" />
                Workspace sign-in
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Core agency shortlist passport â€” same for guest and signed-in */}
      <GuestInsuranceHq />

      <ResearchSessionsPanel cloudRows={cloudData?.researchSessions ?? []} />

      {user && cloudData ? <FreshnessAttention items={cloudData.freshnessItems ?? []} /> : null}

      <SavedResearchPanel cloudRows={cloudData?.calculatorResults ?? []} />

      {/* Marketplace research wallet (guest local + optional cloud) */}
      <ResearchWalletPanel />

      {/* Cloud extras (signed-in only) â€” additive, never a replacement for empty shortlist */}
      {user && cloudData ? (
        <div className="space-y-10 border-t border-slate-200 pt-8">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
            Signed-in extras (optional cloud)
          </p>

          <CloudComparisons comparisons={cloudData.comparisons ?? []} onRefresh={() => router.refresh()} />

          <CloudReviews reviews={cloudData.myReviews ?? []} onRefresh={() => router.refresh()} />

          <CloudDrugBasket
            basket={cloudData.drugBasket ?? null}
            onRefresh={() => router.refresh()}
          />
        </div>
      ) : null}
    </div>
  );
}

function CloudComparisons({
  comparisons,
  onRefresh,
}: {
  comparisons: NonNullable<MyInsuranceDashboardData['comparisons']>;
  onRefresh: () => void;
}) {
  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
          <GitCompare className="h-5 w-5 text-[#0284C7]" />
          Saved comparisons
        </h2>
        <span className="text-sm text-slate-500">{comparisons.length}</span>
      </div>
      {comparisons.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-start gap-3 py-6">
            <p className="text-sm text-slate-600">
              Save a side-by-side comparison from Compare when signed in.
            </p>
            <Button asChild variant="outline" size="sm">
              <Link href={COMPARE_PATH}>Open compare</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <ul className="divide-y rounded-2xl border bg-white shadow-sm">
          {comparisons.map((c) => {
            const slugs = c.items.map((i) => i.provider_slug);
            const href = `${COMPARE_PATH}?${slugs.map((s) => `add=${encodeURIComponent(s)}`).join('&')}&id=${c.id}`;
            return (
              <li
                key={c.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-semibold text-slate-900">{c.title}</p>
                  <p className="text-sm text-slate-600">
                    {c.items.map((i) => i.provider_name).join(' Â· ')}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button asChild size="sm" variant="outline">
                    <Link href={href}>Open</Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      const bound = await bindSignedInWriteForFlight(captureAccountFlight());
                      if (!bound.ok) {
                        toast.error(bound.error);
                        return;
                      }
                      const res = await deleteComparisonAction(c.id, bound.accountId);
                      if (res.ok) {
                        toast.success('Comparison removed');
                        onRefresh();
                      } else toast.error(res.error);
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function CloudReviews({
  reviews,
  onRefresh,
}: {
  reviews: NonNullable<MyInsuranceDashboardData['myReviews']>;
  onRefresh: () => void;
}) {
  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
          <MessageSquare className="h-5 w-5 text-[#0284C7]" />
          My reviews
        </h2>
        <span className="text-sm text-slate-500">{reviews.length}</span>
      </div>
      {reviews.length === 0 ? (
        <p className="text-sm text-slate-500">No reviews yet. Leave one from an agency profile.</p>
      ) : (
        <ul className="divide-y rounded-2xl border bg-white shadow-sm">
          {reviews.map((r) => (
            <li
              key={r.id}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
            >
              <div>
                <span className="inline-flex items-center gap-1 text-sm font-medium text-amber-700">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                  {r.rating}
                </span>
                <p className="mt-1 font-semibold text-slate-900">
                  {r.provider_name || 'Agency'}
                  {r.title ? ` - ${r.title}` : ''}
                </p>
                <p className="mt-1 line-clamp-3 text-sm text-slate-600">{r.content}</p>
              </div>
              <div className="flex gap-2">
                {r.provider_slug ? (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/providers/${r.provider_slug}`}>Profile</Link>
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const bound = await bindSignedInWriteForFlight(captureAccountFlight());
                    if (!bound.ok) {
                      toast.error(bound.error);
                      return;
                    }
                    const res = await deleteMyReviewAction(r.id, bound.accountId);
                    if (res.ok) {
                      toast.success('Review removed');
                      onRefresh();
                    } else toast.error(res.error);
                  }}
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CloudDrugBasket({
  basket: initialBasket,
  onRefresh,
}: {
  basket: MyInsuranceDashboardData['drugBasket'];
  onRefresh: () => void;
}) {
  const { user } = useMyInsurance();
  const [basket, setBasket] = useState<DrugBasketWithItems | null>(initialBasket);
  const [loadingBasket, setLoadingBasket] = useState(false);

  // Re-fetch from server so stale RSC `initial` cannot hide a just-saved basket.
  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!user) {
        setBasket(null);
        return;
      }
      setLoadingBasket(true);
      try {
        const started = captureAccountFlight();
        const res = await getDrugBasketAction();
        if (cancelled) return;
        if (res.ok && !cloudReadMatchesTab(started, res.accountId)) return;
        if (res.ok && res.basket?.items?.length) {
          setBasket(res.basket);
          return;
        }
        // Fall back to device mirror of last successful account save
        const local = loadLocalAccountDrugBasket(user.id);
        if (local?.items?.length) {
          setBasket({
            id: local.basketId || 'local-mirror',
            user_id: user.id,
            name: local.basketName,
            created_at: local.updatedAt,
            updated_at: local.updatedAt,
            items: local.items.map((item, i) => ({
              id: `local-${i}-${item.name}`,
              basket_id: local.basketId || 'local-mirror',
              name: item.name,
              strength: item.strength,
              form: item.form || 'Tablet',
              dosage: item.dosage,
              quantity: item.quantity ?? null,
              notes: item.notes ?? null,
              sort_order: item.sort_order ?? i,
              created_at: local.updatedAt,
            })),
          });
          return;
        }
        if (res.ok) setBasket(res.basket);
        else if (initialBasket) setBasket(initialBasket);
      } finally {
        if (!cancelled) setLoadingBasket(false);
      }
    }

    void load();
    const onMirror = () => {
      void load();
    };
    window.addEventListener('ith-my-insurance-drug-basket', onMirror);
    return () => {
      cancelled = true;
      window.removeEventListener('ith-my-insurance-drug-basket', onMirror);
    };
  }, [user?.id, initialBasket]);

  const items = basket?.items ?? [];

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
          <Pill className="h-5 w-5 text-[#0284C7]" />
          Prescription drug basket
        </h2>
        <span className="text-sm text-slate-500">
          {loadingBasket && items.length === 0 ? 'â€¦' : items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-start gap-3 py-8">
            <Pill className="h-8 w-8 text-slate-300" />
            <p className="font-medium text-slate-800">No medications saved yet</p>
            <p className="text-sm text-slate-600">
              Build a list on the prescription tool, then use Save to My Insurance.
            </p>
            <Button asChild size="sm" className="bg-[#0284C7] hover:bg-[#1E3A8A]">
              <Link href={`${DRUG_BASKET_PATH}?from=hq`}>Build drug basket</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E0F2FE] bg-[#E0F2FE]/50 px-4 py-3">
            <div data-ph-mask>
              <p className="font-medium text-slate-900">
                {basket?.name || 'My prescriptions'}
              </p>
              <p className="text-xs text-slate-500">
                {items.length} medication{items.length === 1 ? '' : 's'}
                {basket?.updated_at
                  ? ` Â· Updated ${new Date(basket.updated_at).toLocaleString()}`
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline">
                <Link href={`${DRUG_BASKET_PATH}?load=account`}>Edit list</Link>
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={async () => {
                  const started = captureAccountFlight();
                  const bound = await bindSignedInWriteForFlight(started, user?.id ?? null);
                  if (!bound.ok) {
                    toast.error(bound.error);
                    return;
                  }
                  const res = await emailDrugBasketAction(bound.accountId);
                  if (res.ok) toast.success('Basket emailed to you');
                  else toast.error(res.error);
                }}
              >
                <Mail className="h-3.5 w-3.5" />
                Email me
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="gap-1.5 text-rose-700"
                onClick={async () => {
                  if (
                    !window.confirm(
                      'Delete this workspace prescription basket? This cannot be undone.'
                    )
                  ) {
                    return;
                  }
                  const bound = await bindSignedInWriteForFlight(captureAccountFlight());
                  if (!bound.ok) {
                    toast.error(bound.error);
                    return;
                  }
                  const res = await deleteDrugBasketAction(bound.accountId);
                  if (res.ok) {
                    clearDrugBasketPrefetch(bound.accountId);
                    clearLocalAccountDrugBasket();
                    setBasket(null);
                    toast.success('Basket removed');
                    onRefresh();
                  } else toast.error(res.error);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete basket
              </Button>
            </div>
          </div>
          <ul className="divide-y rounded-2xl border bg-white shadow-sm" data-ph-mask>
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div>
                  <p className="font-semibold text-slate-900">
                    {item.name}{' '}
                    <span className="font-normal text-slate-600">{item.strength}</span>
                  </p>
                  <p className="text-sm text-slate-600">
                    {item.form} Â· {item.dosage}
                  </p>
                  {item.quantity ? (
                    <p className="text-xs text-slate-500">Qty / supply: {item.quantity}</p>
                  ) : null}
                  {item.notes ? (
                    <p className="text-xs italic text-slate-500">Note: {item.notes}</p>
                  ) : null}
                </div>
                {!String(item.id).startsWith('local-') ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      const bound = await bindSignedInWriteForFlight(captureAccountFlight());
                      if (!bound.ok) {
                        toast.error(bound.error);
                        return;
                      }
                      const res = await removeDrugBasketItemAction(item.id, bound.accountId);
                      if (res.ok) {
                        clearDrugBasketPrefetch(bound.accountId);
                        toast.success('Removed');
                        const next = await getDrugBasketAction();
                        if (next.ok && next.accountId === bound.accountId) {
                          setBasket(next.basket);
                        }
                        onRefresh();
                      } else toast.error(res.error);
                    }}
                  >
                    Remove
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
