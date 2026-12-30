'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useMyInsuranceOptional } from '@/components/my-insurance/my-insurance-provider';
import {
  removeProviderAction,
  saveProviderAction,
} from '@/actions/my-insurance';
import { captureAccountFlight } from '@/lib/my-insurance/account-upload';
import { bindSignedInWriteForFlight } from '@/lib/my-insurance/account-write-bind';
import { prepareInsuranceParentHandoffAction } from '@/actions/insurance-parent-handoff';
import {
  getActivePlan,
  getLastSaveError,
  getProvidersForPlan,
  removeProviderFromPlan,
  saveAsResearching,
  shortlistReplacing,
  shortlistWithDemoteOldest,
  upsertSavedProvider,
  type UpsertSavedProviderResult,
} from '@/lib/my-insurance/storage';
import type { ProviderResearchStatus, SavedProvider } from '@/lib/my-insurance/plan-types';
import {
  SAVE_ACKNOWLEDGEMENT,
  SAVE_CONTROL_OFF,
  SAVE_CONTROL_ON,
  UNSAVE_ACKNOWLEDGEMENT,
} from '@/lib/my-insurance/parent-adapter';
import {
  clearInsuranceParentPending,
  readInsuranceParentPending,
  stashInsuranceParentPending,
} from '@/lib/my-insurance/parent-pending-storage';
import {
  handoffForm,
  markHandoffSent,
  readHandoff,
  rememberHandoff,
  resumeDecision,
  type StoredHandoff,
} from '@/lib/my-insurance/handoff-form';
import { recoverParentPending } from '@/lib/my-insurance/handoff-session';
import {
  removeGuestProvider,
  stashPendingSaveAction,
} from '@/lib/my-insurance/guest-storage';
import { ShortlistFullPanel } from '@/components/my-insurance/shortlist-full-panel';
import { captureTrustEvent } from '@/lib/analytics/trusthub';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  insurerSaveKey,
  isInsurerSaveKey,
  savedProfilePath,
} from '@/lib/my-insurance/saved-keys';

export type SaveProviderButtonProps = {
  providerSlug: string;
  providerName: string;
  /**
   * Present on directory and profile cards.
   * Parent identity is resolved on the server. This value is not sent.
   */
  providerId?: string | null;
  city?: string;
  state?: string;
  licenseSummary?: string;
  lines?: string[];
  className?: string;
  variant?: 'default' | 'outline' | 'secondary';
  /**
   * Directory default: researching.
   * Profile explicit shortlist: shortlisted.
   */
  defaultStatus?: ProviderResearchStatus;
  /** Compact card layout for directory grids */
  compact?: boolean;
  /** Legal-insurer profiles save as insurer:<slug> (never collides with agencies). */
  kind?: 'agency' | 'insurer';
};

function findLocalProvider(slug: string): SavedProvider | null {
  const plan = getActivePlan();
  if (!plan) return null;
  return getProvidersForPlan(plan.id).find((p) => p.providerSlug === slug) ?? null;
}

/**
 * Device-first agency Save toggle.
 * ♡ Save → ♥ Saved → ♡ Save. Saving does not create a Watch.
 * Ask parent sync stays off; a resolved identity is only staged on this device.
 */
export function SaveProviderButton({
  providerSlug,
  providerName,
  city,
  state,
  licenseSummary,
  lines,
  className,
  variant = 'outline',
  defaultStatus = 'shortlisted',
  compact = false,
  kind = 'agency',
}: SaveProviderButtonProps) {
  const storageSlug =
    kind === 'insurer' || isInsurerSaveKey(providerSlug)
      ? insurerSaveKey(providerSlug)
      : providerSlug;
  const mi = useMyInsuranceOptional();
  const intentGeneration = useRef(0);
  const [busy, setBusy] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);
  const [local, setLocal] = useState<SavedProvider | null>(null);
  const [fullPanel, setFullPanel] = useState<SavedProvider[] | null>(null);

  const submitTicket = useCallback((ticket: StoredHandoff) => {
    const form = handoffForm(ticket.target, ticket.continuationRef, ticket.intent);
    if (!form || document.visibilityState === 'hidden') return false;
    markHandoffSent(sessionStorage, ticket);
    const element = document.createElement('form');
    element.method = 'POST';
    element.action = form.action;
    element.target = '_top';
    for (const [name, value] of [['continuationRef', form.continuationRef], ['intent', form.intent]] as const) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      element.append(input);
    }
    document.body.append(element);
    element.submit();
    return true;
  }, []);

  const refresh = useCallback(() => {
    setLocal(findLocalProvider(storageSlug));
  }, [storageSlug]);

  useEffect(() => {
    refresh();
    const onStore = () => refresh();
    window.addEventListener('ith-my-insurance-store', onStore);
    return () => window.removeEventListener('ith-my-insurance-store', onStore);
  }, [refresh]);

  useEffect(() => {
    const abandon = () => clearInsuranceParentPending(storageSlug);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') abandon();
    };
    const decision = recoverParentPending({
      pending: readInsuranceParentPending(storageSlug),
      now: Date.now(),
      pageOpen: document.visibilityState === 'visible',
      locallySaved: Boolean(findLocalProvider(storageSlug)),
    });
    if (decision === 'abandon') abandon();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', abandon);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', abandon);
    };
  }, [storageSlug]);

  useEffect(() => {
    const resume = () => {
      const ticket = readHandoff(sessionStorage, storageSlug, Date.now());
      if (resumeDecision(ticket, document.visibilityState) === 'submit' && ticket) submitTicket(ticket);
    };
    resume();
    document.addEventListener('visibilitychange', resume);
    return () => document.removeEventListener('visibilitychange', resume);
  }, [storageSlug, submitTicket]);

  const skipParentHandoff = isInsurerSaveKey(storageSlug);

  const baseInput = {
    providerSlug: storageSlug,
    providerName,
    city,
    state,
    licenseSummary,
    lines,
    profilePath: savedProfilePath(storageSlug),
  };

  function captureSave(event: 'profile_saved' | 'profile_save_failed' | 'profile_unsaved') {
    captureTrustEvent(event, {
      surface: 'provider_profile',
      state,
      success: event !== 'profile_save_failed',
    });
  }

  function handleResult(result: UpsertSavedProviderResult) {
    const err = getLastSaveError();
    if (err) {
      toast.error(err);
      captureSave('profile_save_failed');
      refresh();
      return;
    }
    if (!result.ok) {
      setFullPanel(result.shortlisted);
      return;
    }
    toast.success(SAVE_ACKNOWLEDGEMENT);
    captureSave('profile_saved');
    refresh();
  }

  async function stageParentIntent(generation: number, intent: 'save' | 'unsave') {
    setKeepOpen(true);
    try {
      const pageOpen = document.visibilityState === 'visible';
      const handoff = await prepareInsuranceParentHandoffAction({
        providerSlug: storageSlug,
        intent,
        pageOpen,
      });
      const current = findLocalProvider(storageSlug);
      const stale =
        generation !== intentGeneration.current ||
        (intent === 'save' ? !current : Boolean(current));
      if (stale || !pageOpen || !handoff.ok) {
        clearInsuranceParentPending(storageSlug);
        return;
      }
      if (handoff.mode === 'continue') {
        const ticket: StoredHandoff = {
          slug: storageSlug,
          target: handoff.target,
          continuationRef: handoff.continuationRef,
          intent: handoff.intent,
          phase: 'staged',
          expiresAt: handoff.expiresAt,
        };
        rememberHandoff(sessionStorage, ticket);
        if (document.visibilityState === 'visible') submitTicket(ticket);
        return;
      }
      stashInsuranceParentPending(storageSlug, handoff.pending);
    } catch {
      if (generation === intentGeneration.current) {
        clearInsuranceParentPending(storageSlug);
      }
    } finally {
      setKeepOpen(false);
    }
  }

  async function saveWithStatus(status: ProviderResearchStatus) {
    if (busy) return;
    setBusy(true);
    try {
      const result = upsertSavedProvider({
        ...baseInput,
        status,
        shortlistPolicy: 'block',
      });
      if (!result.ok) {
        setFullPanel(result.shortlisted);
        return;
      }
      const err = getLastSaveError();
      if (err) {
        toast.error(err);
        captureSave('profile_save_failed');
        refresh();
        return;
      }
      let cloudFailed = false;
      if (mi?.user) {
        if (!mi.isProviderSaved(storageSlug)) {
          const bound = await bindSignedInWriteForFlight(captureAccountFlight(), mi.user.id);
          if (!bound.ok) {
            cloudFailed = true;
          } else {
            const cloud = await saveProviderAction({ providerSlug: storageSlug, providerName }, bound.accountId);
            mi.markProviderSaved(storageSlug);
            cloudFailed = !cloud.ok;
          }
        }
      } else {
        stashPendingSaveAction({
          type: 'provider',
          payload: { providerSlug: storageSlug, providerName },
        });
      }
      const generation = intentGeneration.current + 1;
      intentGeneration.current = generation;
      if (!skipParentHandoff) void stageParentIntent(generation, 'save');
      toast.success(SAVE_ACKNOWLEDGEMENT);
      captureSave('profile_saved');
      if (cloudFailed) captureSave('profile_save_failed');
      refresh();
    } finally {
      setBusy(false);
    }
  }

  const saved = Boolean(local) || (mi?.user ? mi.isProviderSaved(storageSlug) : false);

  async function handlePrimaryClick() {
    if (busy) return;
    if (saved) {
      setBusy(true);
      try {
        if (mi?.user) {
          const bound = await bindSignedInWriteForFlight(captureAccountFlight(), mi.user.id);
          if (!bound.ok) {
            toast.error(bound.error || 'Could not unsave');
            return;
          }
          const cloud = await removeProviderAction(storageSlug, bound.accountId);
          if (!cloud.ok) {
            toast.error(cloud.error || 'Could not unsave');
            return;
          }
          mi.unmarkProviderSaved(storageSlug);
          removeProviderFromPlan(storageSlug);
        } else {
          removeProviderFromPlan(storageSlug);
          removeGuestProvider(storageSlug);
        }
        const generation = intentGeneration.current + 1;
        intentGeneration.current = generation;
        if (!skipParentHandoff) void stageParentIntent(generation, 'unsave');
        toast.message(UNSAVE_ACKNOWLEDGEMENT);
        captureSave('profile_unsaved');
        refresh();
      } finally {
        setBusy(false);
      }
      return;
    }
    await saveWithStatus(defaultStatus);
  }

  function finishPanelSave(result: UpsertSavedProviderResult) {
    if (result.ok && !getLastSaveError()) {
      const generation = intentGeneration.current + 1;
      intentGeneration.current = generation;
      if (!skipParentHandoff) void stageParentIntent(generation, 'save');
    }
    handleResult(result);
  }

  return (
    <>
      <div className={cn('relative inline-flex flex-col items-stretch gap-1', className)}>
        <Button
          type="button"
          variant={saved ? 'secondary' : variant}
          size="sm"
          onClick={handlePrimaryClick}
          disabled={busy || mi?.loading}
          className={cn('gap-1.5 min-h-11', compact && 'text-xs')}
          aria-pressed={saved}
          aria-label={saved ? SAVE_CONTROL_ON : SAVE_CONTROL_OFF}
        >
          {saved ? SAVE_CONTROL_ON : SAVE_CONTROL_OFF}
        </Button>
        {keepOpen ? (
          <p className="mt-1 text-xs text-zinc-600" role="status">Keep this page open</p>
        ) : null}
      </div>

      {fullPanel ? (
        <ShortlistFullPanel
          shortlisted={fullPanel}
          incomingName={providerName}
          onCancel={() => setFullPanel(null)}
          onDemoteOldest={() => {
            const result = shortlistWithDemoteOldest({ ...baseInput, status: 'shortlisted' });
            setFullPanel(null);
            void finishPanelSave(result);
          }}
          onReplace={(slug) => {
            const result = shortlistReplacing({ ...baseInput, status: 'shortlisted' }, slug);
            setFullPanel(null);
            void finishPanelSave(result);
          }}
          onSaveAsResearching={() => {
            const result = saveAsResearching({ ...baseInput });
            setFullPanel(null);
            void finishPanelSave(result);
          }}
        />
      ) : null}
    </>
  );
}
