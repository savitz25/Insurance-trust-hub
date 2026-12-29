'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { createBrowserSupabaseClient } from '@/lib/supabase/client';
import {
  ensureUserProfileAction,
  getMyInsuranceDashboardData,
  listSavedProviderSlugsAction,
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
import { consumePendingSaveAction } from '@/lib/my-insurance/guest-storage';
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
  welcomeCloudListApplies,
} from '@/lib/my-insurance/account-upload';
import { guestCalculatorSnapshotsForMerge } from '@/lib/my-insurance/storage';
import {
  deviceImportFingerprint,
  durableImportAttemptId,
  importAttemptCompleted,
  markImportAttemptCompleted,
} from '@/lib/my-insurance/guest-import-plan';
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

  const refreshSaved = useCallback(async () => {
    const cloud = user ? await listSavedProviderSlugsAction() : [];
    const local = localProviderSlugs();
    setSavedProviderSlugs(unionSlugs(cloud, local));
  }, [user]);

  const executePending = useCallback(async () => {
    const pending = consumePendingSaveAction();
    if (!pending) return;

    if (pending.type === 'provider') {
      const res = await saveProviderAction(pending.payload);
      if (res.ok) {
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
      });
      if (res.ok) {
        toast.success('Saved to Insurance HQ', {
          description: 'Your plan research is in My Insurance',
        });
      } else toast.error(res.error);
      return;
    }

    if (pending.type === 'research_session') {
      const res = await saveResearchSessionAction(pending.payload, { sendEmail: true });
      if (res.ok) {
        toast.success('Research session saved to Insurance HQ');
      } else toast.error(res.error);
      return;
    }

    if (pending.type === 'drug_basket') {
      const res = await saveDrugBasketAction({
        items: pending.payload.items,
        basketName: pending.payload.basketName,
        sendEmail: true,
      });
      if (res.ok) {
        const { saveLocalAccountDrugBasket } = await import(
          '@/lib/my-insurance/drug-basket-local'
        );
        const client = createBrowserSupabaseClient();
        const uid = client
          ? (await client.auth.getUser()).data.user?.id
          : null;
        if (uid) {
          saveLocalAccountDrugBasket({
            userId: uid,
            basketName: pending.payload.basketName || 'My prescriptions',
            items: pending.payload.items,
            updatedAt: new Date().toISOString(),
            basketId: res.basketId,
          });
        }
        toast.success('Prescription list saved to My Insurance', {
          description: `${pending.payload.items.length} medication${
            pending.payload.items.length === 1 ? '' : 's'
          } saved in the My Insurance workspace`,
        });
        window.dispatchEvent(new CustomEvent('ith-my-insurance-drug-basket'));
      } else {
        toast.error(res.error);
      }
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
    const providerFingerprint = `${started.accountId}:providers:${deviceImportFingerprint({
      providerSlugs: localList.map((p) => p.providerSlug),
    })}`;
    if (localList.length > 0 && !importAttemptCompleted(attemptStorage, providerFingerprint)) {
      durableImportAttemptId(attemptStorage, providerFingerprint, () => crypto.randomUUID());
      const res = await mergeGuestProvidersAction(localList, started.accountId);
      if (!stillThisAccount()) return;
      if (res.ok) {
        markImportAttemptCompleted(attemptStorage, providerFingerprint);
        if (res.merged > 0) importedToCloud = res.merged;
      }
    }

    try {
      const snaps = guestCalculatorSnapshotsForMerge();
      const calcFingerprint = `${started.accountId}:calcs:${JSON.stringify(
        snaps.map((s) => s.id).sort(),
      )}`;
      if (snaps.length > 0 && !importAttemptCompleted(attemptStorage, calcFingerprint)) {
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
        if (res.ok) markImportAttemptCompleted(attemptStorage, calcFingerprint);
      }
    } catch {
      /* local research remains on device */
    }

    try {
      const sessions = guestSessionsForMerge();
      const sessionFingerprint = `${started.accountId}:sessions:${JSON.stringify(
        sessions.map((s) => s.resumeHref).sort(),
      )}`;
      if (sessions.length > 0 && !importAttemptCompleted(attemptStorage, sessionFingerprint)) {
        durableImportAttemptId(attemptStorage, sessionFingerprint, () => crypto.randomUUID());
        const res = await mergeGuestResearchSessionsAction(sessions, started.accountId);
        if (!stillThisAccount()) return;
        if (res.ok) markImportAttemptCompleted(attemptStorage, sessionFingerprint);
      }
    } catch {
      /* guest sessions stay on device */
    }

    try {
      const dash = await getMyInsuranceDashboardData();
      if (!stillThisAccount()) return;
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

    const cloudSlugs = await listSavedProviderSlugsAction();
    if (!stillThisAccount()) return;
    setSavedProviderSlugs(unionSlugs(cloudSlugs, localProviderSlugs()));

    if (opts?.announce && (localList.length > 0 || importedToLocal > 0 || importedToCloud > 0)) {
      toast.success('Restored your saved agencies on this device.');
    }

    window.dispatchEvent(new CustomEvent('ith-my-insurance-store'));
  }, []);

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
      void supabase.auth.getUser().then(({ data }) => {
        if (!mounted) return;
        if (readAccountEpoch() !== startedEpoch) return;
        handleInsuranceAuthIdentity(data.user?.id ?? null);
        setUser(data.user ?? null);
        setLoading(false);
        if (data.user) {
          void ensureUserProfileAction();
          void executePending();
          if (opts?.importGuest) void syncAuthContinuity({ announce: false });
        } else {
          setSavedProviderSlugs(new Set(localProviderSlugs()));
        }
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
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      const nextUser = session?.user ?? null;
      if (event === 'SIGNED_OUT') {
        handleInsuranceAuthIdentity(null);
        setUser(null);
        setSavedProviderSlugs(new Set(localProviderSlugs()));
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
        await ensureUserProfileAction();
        await executePending();
        await syncAuthContinuity({ announce: true });
      }
    });

    const onStore = () => {
      setSavedProviderSlugs(new Set(localProviderSlugs()));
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
        setSavedProviderSlugs(new Set(localProviderSlugs()));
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
