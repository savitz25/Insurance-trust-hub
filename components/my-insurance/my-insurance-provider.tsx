'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { createBrowserSupabaseClient } from '@/lib/supabase/client';
import {
  ensureUserProfileAction,
  getMyInsuranceDashboardData,
  listSavedProviderSlugsAction,
  getDrugBasketAction,
  mergeGuestCalculatorSnapshotsAction,
  mergeGuestProvidersAction,
  mergeGuestResearchSessionsAction,
  saveCalculatorResultAction,
  saveDrugBasketAction,
  saveProviderAction,
  saveResearchSessionAction,
} from '@/actions/my-insurance';
import { guestSessionsForMerge } from '@/lib/my-insurance/session-storage';
import {
  collectLocalProvidersForMerge,
  importCloudProvidersIntoLocal,
  localProviderSlugs,
  snapshotLocalPlans,
} from '@/lib/my-insurance/auth-continuity';
import {
  consumePendingSaveAction,
  peekPendingSaveAction,
  stashPendingSaveAction,
} from '@/lib/my-insurance/guest-storage';
import {
  applyExternalAuthStorageEvent,
  applyServerAccountPlanRelease,
  handleInsuranceAuthIdentity,
  markIdentityCheckPending,
} from '@/lib/my-insurance/account-tab';
import { armIdentityCheckIfUnchecked, readAccountEpoch } from '@/lib/my-insurance/plan-owner';
import { ACCOUNT_PLAN_RELEASE_COOKIE } from '@/lib/my-insurance/account-plan-release-cookie';
import {
  accountFlightApplies,
  captureAccountFlight,
  cloudReadMatchesTab,
  normalizeCloudSlugList,
  welcomeCloudListApplies,
} from '@/lib/my-insurance/account-upload';
import { bindSignedInWrite, bindStillApplies } from '@/lib/my-insurance/account-write-bind';
import { guestCalculatorSnapshotsForMerge, MAX_SAVED_PROVIDERS } from '@/lib/my-insurance/storage';
import { claimImportedGuestData } from '@/lib/my-insurance/guest-claim';
import { pushAccountOverflow } from '@/lib/my-insurance/account-overflow';
import {
  deviceImportFingerprint,
  durableImportAttemptId,
  importAttemptCompleted,
  markImportAttemptCompleted,
} from '@/lib/my-insurance/guest-import-plan';
import { activeAccountPartition } from '@/lib/my-insurance/device-partition';
import { toast } from 'sonner';

type AuthContext = 'provider' | 'general';

type MyInsuranceContextValue = {
  user: User | null;
  loading: boolean;
  authOpen: boolean;
  authContext: AuthContext;
  redirectPath: string;
  /** Cloud ∪ local slugs for Save button / badge */
  savedProviderSlugs: Set<string>;
  openAuth: (opts?: { context?: AuthContext; redirectPath?: string }) => void;
  closeAuth: () => void;
  requireAuth: (opts?: { context?: AuthContext; redirectPath?: string }) => boolean;
  isProviderSaved: (slug: string) => boolean;
  markProviderSaved: (slug: string) => void;
  unmarkProviderSaved: (slug: string) => void;
  refreshSaved: () => Promise<void>;
  /** Sync guest → cloud and cloud → guest. Never clears localStorage. */
  syncAuthContinuity: (opts?: { announce?: boolean }) => Promise<void>;
  signOutLocal: () => Promise<void>;
};

const MyInsuranceContext = createContext<MyInsuranceContextValue | null>(null);

function unionSlugs(cloud: string[], local: string[]): Set<string> {
  return new Set([...cloud, ...local]);
}

export function MyInsuranceProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authOpen, setAuthOpen] = useState(false);
  const [authContext, setAuthContext] = useState<AuthContext>('general');
  const [redirectPath, setRedirectPath] = useState('/my-insurance');
  const [savedProviderSlugs, setSavedProviderSlugs] = useState<Set<string>>(new Set());
  const cloudSlugsForAccountRef = useRef<{ accountId: string | null; slugs: string[] }>({
    accountId: null,
    slugs: [],
  });

  const rememberCloudSlugs = useCallback((accountId: string | null, slugs: string[]) => {
    cloudSlugsForAccountRef.current = { accountId, slugs };
  }, []);

  const refreshSaved = useCallback(async () => {
    const started = captureAccountFlight();
    const cloud = user ? await listSavedProviderSlugsAction() : { accountId: null, slugs: [] };
    const listed = normalizeCloudSlugList(cloud);
    if (user && !cloudReadMatchesTab(started, listed.accountId)) {
      return;
    }
    if (listed.accountId) rememberCloudSlugs(listed.accountId, listed.slugs);
    const local = localProviderSlugs();
    setSavedProviderSlugs(unionSlugs(listed.slugs, local));
  }, [user, rememberCloudSlugs]);

  const pendingInFlightRef = useRef(false);

  const executePending = useCallback(async () => {
    if (pendingInFlightRef.current) return;
    const pending = peekPendingSaveAction();
    if (!pending) return;
    const firstAccount = pending.boundAccountId ?? captureAccountFlight().accountId;
    if (!firstAccount) return;
    if (!pending.boundAccountId) {
      stashPendingSaveAction({ ...pending, boundAccountId: firstAccount });
    }
    pendingInFlightRef.current = true;
    try {
      const started = captureAccountFlight();
      const bound = await bindSignedInWrite(firstAccount);
      if (!bindStillApplies(started, bound) || bound.accountId !== firstAccount) return;

      if (pending.type === 'provider') {
        const res = await saveProviderAction(pending.payload, bound.accountId);
        if (res.ok) {
          consumePendingSaveAction();
          markImportAttemptCompleted(
            localStorage,
            `${bound.accountId}:provider:${pending.payload.providerSlug}`,
          );
          setSavedProviderSlugs((prev) => new Set(prev).add(pending.payload.providerSlug));
          toast.success(`${pending.payload.providerName} saved to My Insurance`);
        }
        return;
      }

      if (pending.type === 'calculator') {
        const res = await saveCalculatorResultAction({
          calculatorId: pending.payload.calculatorId,
          title: pending.payload.title,
          snapshot: pending.payload.snapshot,
          sendEmail: true,
        }, bound.accountId);
        if (res.ok) {
          consumePendingSaveAction();
          markImportAttemptCompleted(
            localStorage,
            `${bound.accountId}:calc:${pending.payload.calculatorId}::${pending.payload.title}`,
          );
          toast.success('Saved to Insurance HQ', {
            description: 'Your plan research is in My Insurance',
          });
        } else toast.error(res.error);
        return;
      }

      if (pending.type === 'research_session') {
        const res = await saveResearchSessionAction(pending.payload, { sendEmail: true }, bound.accountId);
        if (res.ok) {
          consumePendingSaveAction();
          if (pending.payload.resumeHref) {
            markImportAttemptCompleted(
              localStorage,
              `${bound.accountId}:session:${pending.payload.resumeHref}`,
            );
          }
          toast.success('Research session saved to Insurance HQ');
        } else toast.error(res.error);
        return;
      }

      if (pending.type === 'drug_basket') {
        const cloudRes = await getDrugBasketAction();
        const listedId = cloudRes.ok ? cloudRes.accountId : null;
        if (!cloudRes.ok || !cloudReadMatchesTab(started, listedId)) {
          return;
        }
        const sig = (item: { name?: string; strength?: string; form?: string; dosage?: string }) =>
          `${item.name || ''}|${item.strength || ''}|${item.form || ''}|${item.dosage || ''}`.toLowerCase();
        const bySig = new Map<string, (typeof pending.payload.items)[number]>();
        for (const item of cloudRes.basket?.items ?? []) {
          bySig.set(sig(item), item);
        }
        for (const item of pending.payload.items) {
          const key = sig(item);
          if (!bySig.has(key)) bySig.set(key, item);
        }
        const combined = [...bySig.values()];
        const res = await saveDrugBasketAction({
          items: combined,
          basketName: pending.payload.basketName,
          sendEmail: true,
        }, bound.accountId);
        if (res.ok) {
          consumePendingSaveAction();
          const { saveLocalAccountDrugBasket } = await import(
            '@/lib/my-insurance/drug-basket-local'
          );
          saveLocalAccountDrugBasket({
            userId: bound.accountId,
            basketName: pending.payload.basketName || 'My prescriptions',
            items: combined,
            updatedAt: new Date().toISOString(),
            basketId: res.basketId,
          });
          toast.success('Prescription list saved to My Insurance', {
            description: `${combined.length} medication${
              combined.length === 1 ? '' : 's'
            } saved in the My Insurance workspace`,
          });
          window.dispatchEvent(new CustomEvent('ith-my-insurance-drug-basket'));
        } else {
          toast.error(res.error);
        }
      }
    } finally {
      pendingInFlightRef.current = false;
    }
  }, []);

  /**
   * Guest-first continuity (Phase D multi-plan safe):
   * 1. Snapshot local plans — never drop them if cloud is empty
   * 2. Import local providers → cloud (by slug for cloud table)
   * 3. Import cloud-only rows → active plan as (planId, providerSlug) union
   * 4. Never clear localStorage / plans / compare tray
   * @param opts.announce — toast on explicit sign-in when local had data
   */
  const syncAuthContinuity = useCallback(async (opts?: { announce?: boolean }) => {
    if (typeof window === 'undefined') return;
    const started = captureAccountFlight();
    if (!accountFlightApplies(started) || !started.accountId) return;

    const stillThisAccount = () =>
      accountFlightApplies(started) && welcomeCloudListApplies(started.accountId);

    const plansBefore = snapshotLocalPlans();
    const localList = collectLocalProvidersForMerge();
    let importedToCloud = 0;
    let importedToLocal = 0;

    const attemptStorage = localStorage;
    const dashEarly = await getMyInsuranceDashboardData();
    if (!stillThisAccount()) return;
    if (
      dashEarly?.accountId &&
      !cloudReadMatchesTab(started, dashEarly.accountId)
    ) {
      return;
    }
    const dashMatched = Boolean(dashEarly) && cloudReadMatchesTab(started, dashEarly?.accountId);
    const trustedDash = dashMatched ? dashEarly : null;
    const cloudProviderCount = trustedDash?.savedProviders?.length ?? 0;
    const cloudSlugs = new Set((trustedDash?.savedProviders ?? []).map((p) => p.provider_slug));
    const newcomers = localList.filter((p) => !cloudSlugs.has(p.providerSlug));
    const room = Math.max(0, MAX_SAVED_PROVIDERS - cloudProviderCount);
    const toCloud = newcomers.slice(0, room);
    const overflowProviders = newcomers.slice(room).map((row) => ({ ...row, owner: started.accountId }));
    if (overflowProviders.length > 0) {
      pushAccountOverflow(started.accountId, { providers: overflowProviders });
    }
    const unsentProviders = toCloud.filter(
      (p) => !importAttemptCompleted(attemptStorage, `${started.accountId}:provider:${p.providerSlug}`),
    );
    if (unsentProviders.length > 0) {
      const providerFingerprint = `${started.accountId}:providers:${deviceImportFingerprint({
        providerSlugs: unsentProviders.map((p) => p.providerSlug),
      })}`;
      durableImportAttemptId(attemptStorage, providerFingerprint, () => crypto.randomUUID());
      const res = await mergeGuestProvidersAction(unsentProviders, started.accountId);
      if (!stillThisAccount()) return;
      if (res.ok) {
        const stored = Array.isArray(res.stored)
          ? res.stored
          : unsentProviders.map((p) => p.providerSlug);
        for (const slug of stored) {
          markImportAttemptCompleted(attemptStorage, `${started.accountId}:provider:${slug}`);
        }
        if (res.merged > 0) importedToCloud = res.merged;
      }
    }

    try {
      const snaps = guestCalculatorSnapshotsForMerge();
      if (snaps.length > 0) {
        const calcFingerprint = `${started.accountId}:calcs:${JSON.stringify(
          snaps.map((s) => s.id).sort(),
        )}`;
        durableImportAttemptId(attemptStorage, calcFingerprint, () => crypto.randomUUID());
        const res = await mergeGuestCalculatorSnapshotsAction(
          snaps.map((s) => ({
            toolId: s.toolId,
            title: s.title,
            summary: s.summary,
            href: s.href,
            payload: s.payload,
          })),
          started.accountId,
        );
        if (!stillThisAccount()) return;
        if (res.ok) {
          const stored = Array.isArray(res.stored)
            ? res.stored
            : snaps.map((s) => `${s.toolId}::${s.title}`);
          for (const id of stored) {
            markImportAttemptCompleted(attemptStorage, `${started.accountId}:calc:${id}`);
          }
        }
      }
    } catch {
      /* local research remains on device */
    }

    try {
      const sessions = guestSessionsForMerge().filter(
        (s) =>
          !importAttemptCompleted(
            attemptStorage,
            `${started.accountId}:session:${s.resumeHref}`,
          ),
      );
      if (sessions.length > 0) {
        const sessionFingerprint = `${started.accountId}:sessions:${JSON.stringify(
          sessions.map((s) => s.resumeHref).sort(),
        )}`;
        durableImportAttemptId(attemptStorage, sessionFingerprint, () => crypto.randomUUID());
        const res = await mergeGuestResearchSessionsAction(sessions, started.accountId);
        if (!stillThisAccount()) return;
        if (res.ok) {
          const stored = Array.isArray(res.stored)
            ? res.stored
            : sessions.map((s) => s.resumeHref);
          for (const href of stored) {
            markImportAttemptCompleted(attemptStorage, `${started.accountId}:session:${href}`);
          }
        }
      }
    } catch {
      /* guest sessions stay on device */
    }

    if (!stillThisAccount()) return;
    claimImportedGuestData(started.accountId);

    try {
      const dash = await getMyInsuranceDashboardData();
      const listedId = dash?.accountId;
      if (!cloudReadMatchesTab(started, listedId)) return;
      const cloudRows = dash?.savedProviders ?? [];
      if (cloudRows.length > 0) {
        importedToLocal = importCloudProvidersIntoLocal(
          cloudRows.map((p) => ({
            provider_slug: p.provider_slug,
            provider_name: p.provider_name,
          }))
        );
      }
    } catch {
      /* ignore — local remains source of truth */
    }

    if (!stillThisAccount()) return;

    const plansAfter = snapshotLocalPlans();
    if (
      plansBefore.planCount > 0 &&
      plansAfter.planCount < plansBefore.planCount &&
      typeof console !== 'undefined'
    ) {
      console.error('[my-insurance] syncAuthContinuity: local plans decreased (bug)', {
        plansBefore,
        plansAfter,
      });
    }

    const cloudSlugsRaw = await listSavedProviderSlugsAction();
    const listed = normalizeCloudSlugList(cloudSlugsRaw);
    if (!cloudReadMatchesTab(started, listed.accountId)) return;
    rememberCloudSlugs(started.accountId, listed.slugs);
    setSavedProviderSlugs(unionSlugs(listed.slugs, localProviderSlugs()));

    if (opts?.announce && (localList.length > 0 || importedToLocal > 0 || importedToCloud > 0)) {
      toast.success('Restored your saved agencies on this device.');
    }

    window.dispatchEvent(new CustomEvent('ith-my-insurance-store'));
  }, [rememberCloudSlugs]);

  useLayoutEffect(() => {
    armIdentityCheckIfUnchecked();
  }, []);

  useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    let mounted = true;

    const recheckSignedInAccount = (opts?: { importGuest?: boolean }) => {
      const startedEpoch = readAccountEpoch();
      markIdentityCheckPending();
      applyServerAccountPlanRelease(document.cookie, () => {
        document.cookie = `${ACCOUNT_PLAN_RELEASE_COOKIE}=; Path=/; Max-Age=0`;
      });
      if (!supabase) {
        handleInsuranceAuthIdentity(null);
        setSavedProviderSlugs(new Set(localProviderSlugs()));
        setLoading(false);
        return;
      }
      void supabase.auth
        .getUser()
        .then(({ data }) => {
          if (!mounted) return;
          try {
            if (readAccountEpoch() !== startedEpoch) return;
            handleInsuranceAuthIdentity(data.user?.id ?? null);
            setUser(data.user ?? null);
            if (data.user) {
              const importGuest = opts?.importGuest;
              void (async () => {
                await ensureUserProfileAction(data.user.id);
                await executePending();
                if (importGuest) await syncAuthContinuity({ announce: false });
              })();
            } else {
              rememberCloudSlugs(null, []);
              setSavedProviderSlugs(new Set(localProviderSlugs()));
            }
          } finally {
            setLoading(false);
          }
        })
        .catch(() => {
          if (mounted) setLoading(false);
        });
    };

    const onStorage = (event: StorageEvent) => {
      if (applyExternalAuthStorageEvent(event.key, event.newValue)) {
        setUser(null);
        setSavedProviderSlugs(new Set(localProviderSlugs()));
      }
    };
    const onFocusOrShow = () => {
      recheckSignedInAccount();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') recheckSignedInAccount();
    };

    recheckSignedInAccount({ importGuest: true });
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onFocusOrShow);
    window.addEventListener('pageshow', onFocusOrShow);
    document.addEventListener('visibilitychange', onVisible);

    if (!supabase) {
      return () => {
        mounted = false;
        window.removeEventListener('storage', onStorage);
        window.removeEventListener('focus', onFocusOrShow);
        window.removeEventListener('pageshow', onFocusOrShow);
        document.removeEventListener('visibilitychange', onVisible);
      };
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const nextUser = session?.user ?? null;
      if (event === 'SIGNED_OUT') {
        handleInsuranceAuthIdentity(null);
        setUser(null);
        rememberCloudSlugs(null, []);
        setSavedProviderSlugs(new Set(localProviderSlugs()));
        setLoading(false);
        window.dispatchEvent(new CustomEvent('ith-my-insurance-store'));
        return;
      }
      if (
        nextUser &&
        (event === 'SIGNED_IN' || event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED')
      ) {
        handleInsuranceAuthIdentity(nextUser.id);
      }
      setUser(nextUser);
      if (event === 'SIGNED_IN' && nextUser) {
        setAuthOpen(false);
        setLoading(false);
        const signedInId = nextUser.id;
        window.setTimeout(() => {
          if (!mounted) return;
          void (async () => {
            await ensureUserProfileAction(signedInId);
            await executePending();
            await syncAuthContinuity({ announce: true });
          })();
        }, 0);
      }
    });

    const onStore = () => {
      const account = activeAccountPartition();
      const cached = cloudSlugsForAccountRef.current;
      if (!account || cached.accountId !== account) {
        rememberCloudSlugs(account, []);
        setSavedProviderSlugs(new Set(localProviderSlugs()));
        return;
      }
      setSavedProviderSlugs(unionSlugs(cached.slugs, localProviderSlugs()));
    };
    window.addEventListener('ith-my-insurance-store', onStore);

    return () => {
      mounted = false;
      subscription.unsubscribe();
      window.removeEventListener('ith-my-insurance-store', onStore);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onFocusOrShow);
      window.removeEventListener('pageshow', onFocusOrShow);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [executePending, syncAuthContinuity]);

  const openAuth = useCallback(
    (opts?: { context?: AuthContext; redirectPath?: string }) => {
      if (opts?.context) setAuthContext(opts.context);
      if (opts?.redirectPath) setRedirectPath(opts.redirectPath);
      setAuthOpen(true);
    },
    []
  );

  const closeAuth = useCallback(() => setAuthOpen(false), []);

  const requireAuth = useCallback(
    (opts?: { context?: AuthContext; redirectPath?: string }) => {
      if (user) return true;
      openAuth(opts);
      return false;
    },
    [openAuth, user]
  );

  const value = useMemo<MyInsuranceContextValue>(
    () => ({
      user,
      loading,
      authOpen,
      authContext,
      redirectPath,
      savedProviderSlugs,
      openAuth,
      closeAuth,
      requireAuth,
      isProviderSaved: (slug) => savedProviderSlugs.has(slug),
      markProviderSaved: (slug) =>
        setSavedProviderSlugs((prev) => new Set(prev).add(slug)),
      unmarkProviderSaved: (slug) =>
        setSavedProviderSlugs((prev) => {
          const next = new Set(prev);
          // Keep local truth: if still in local store, leave marked
          if (localProviderSlugs().includes(slug)) return prev;
          next.delete(slug);
          return next;
        }),
      refreshSaved,
      syncAuthContinuity,
      signOutLocal: async () => {
        handleInsuranceAuthIdentity(null);
        const supabase = createBrowserSupabaseClient();
        await supabase?.auth.signOut();
        setUser(null);
        rememberCloudSlugs(null, []);
        setSavedProviderSlugs(new Set(localProviderSlugs()));
        setLoading(false);
      },
    }),
    [
      user,
      loading,
      authOpen,
      authContext,
      redirectPath,
      savedProviderSlugs,
      openAuth,
      closeAuth,
      requireAuth,
      refreshSaved,
      syncAuthContinuity,
      rememberCloudSlugs,
    ]
  );

  return (
    <MyInsuranceContext.Provider value={value}>{children}</MyInsuranceContext.Provider>
  );
}

export function useMyInsurance() {
  const ctx = useContext(MyInsuranceContext);
  if (!ctx) {
    throw new Error('useMyInsurance must be used within MyInsuranceProvider');
  }
  return ctx;
}

/** Safe hook when provider may be absent */
export function useMyInsuranceOptional() {
  return useContext(MyInsuranceContext);
}
