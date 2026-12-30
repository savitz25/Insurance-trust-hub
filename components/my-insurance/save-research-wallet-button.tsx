'use client';

import { useState } from 'react';
import { BookmarkPlus, Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useMyInsuranceOptional } from '@/components/my-insurance/my-insurance-provider';
import {
  clearWalletUnsyncedIncluded,
  explorerSessionCannotFit,
  finalizeWalletGuestClaim,
  loadResearchWallet,
  mergeSignedInWalletFromGuest,
  saveExplorerSessionToWallet,
  saveResearchWallet,
  snapshotWalletUnsynced,
  upsertWalletPlan,
  WALLET_FULL_MESSAGE,
  walletCannotFitPlan,
  walletHasExplorerSessionItems,
  walletHasPlan,
  walletPlanWouldExceedCap,
  type WalletSavedPlan,
} from '@/lib/my-insurance/research-wallet';
import {
  getResearchWalletCloudAction,
  saveResearchWalletCloudAction,
} from '@/actions/my-insurance';
import { captureAccountFlight, cloudReadMatchesTab } from '@/lib/my-insurance/account-upload';
import { bindSignedInWriteForFlight } from '@/lib/my-insurance/account-write-bind';
import { trackMarketplaceEvent } from '@/lib/marketplace/analytics';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

type SessionProps = {
  mode: 'session';
  zip?: string | null;
  year?: number | null;
  scenario?: string | null;
  countyPath?: string | null;
  doctors?: Array<{ npi: string; name: string; specialty?: string | null }>;
  drugs?: Array<{ rxcui: string; name: string; strength?: string | null }>;
  customCare?: {
    primaryCareVisits?: number;
    specialistVisits?: number;
    erVisits?: number;
    genericRxMonths?: number;
    brandRxMonths?: number;
    imagingOrProcedure?: boolean;
  } | null;
  className?: string;
  size?: 'default' | 'sm';
  label?: string;
};

type PlanProps = {
  mode: 'plan';
  plan: Omit<WalletSavedPlan, 'id' | 'savedAt'>;
  className?: string;
  size?: 'default' | 'sm';
  label?: string;
};

type Props = SessionProps | PlanProps;

/**
 * Explicit save into research wallet (guest local; cloud when signed in).
 * Never a forced gate to use Explorer.
 */
export function SaveResearchWalletButton(props: Props) {
  const mi = useMyInsuranceOptional();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [fullMessage, setFullMessage] = useState<string | null>(null);

  async function handleSave() {
    if (saving || saved) return;
    setSaving(true);
    try {
      const sessionInput =
        props.mode === 'session'
          ? {
              zip: props.zip,
              year: props.year,
              scenario: props.scenario,
              countyPath: props.countyPath,
              doctors: props.doctors,
              drugs: props.drugs,
              customCare: props.customCare,
            }
          : null;

      if (props.mode === 'session' && sessionInput) {
        if (mi?.user) {
          const started = captureAccountFlight();
          const bound = await bindSignedInWriteForFlight(started, mi.user.id);
          if (!bound.ok) {
            toast.error(bound.error || 'Could not store in My Insurance');
            return;
          }
          const read = await getResearchWalletCloudAction();
          const listedId = read.ok ? read.accountId : null;
          if (!read.ok || !cloudReadMatchesTab(started, listedId)) {
            toast.error(read.ok ? 'Could not store in My Insurance' : read.error);
            return;
          }
          const current = mergeSignedInWalletFromGuest(bound.accountId, read.payload);
          if (explorerSessionCannotFit(current.wallet, sessionInput)) {
            setFullMessage(WALLET_FULL_MESSAGE);
            toast.error(WALLET_FULL_MESSAGE);
            return;
          }
          const replaced = saveResearchWallet(current.wallet, {
            preserveUpdatedAt: current.hadCloud,
            skipUnsynced: true,
          });
          if (!replaced.ok) {
            toast.error(replaced.error);
            return;
          }
          saveExplorerSessionToWallet(sessionInput);
          if (!walletHasExplorerSessionItems(loadResearchWallet(), sessionInput)) {
            setFullMessage(WALLET_FULL_MESSAGE);
            toast.error(WALLET_FULL_MESSAGE);
            return;
          }
          if (props.doctors?.length) {
            trackMarketplaceEvent('wallet_save_doctor', { count: props.doctors.length });
          }
          if (props.drugs?.length) {
            trackMarketplaceEvent('wallet_save_drug', { count: props.drugs.length });
          }
          trackMarketplaceEvent('wallet_save_plan', { type: 'session' });
          const included = snapshotWalletUnsynced(bound.accountId);
          const fitted = mergeSignedInWalletFromGuest(bound.accountId, read.payload);
          const localSave = saveResearchWallet(fitted.wallet, {
            preserveUpdatedAt: fitted.hadCloud,
            skipUnsynced: true,
          });
          if (!localSave.ok) {
            toast.error(localSave.error);
            return;
          }
          const cloudSave = await saveResearchWalletCloudAction(fitted.wallet, bound.accountId);
          if (!cloudSave.ok) {
            toast.error(cloudSave.error || 'Could not store in My Insurance');
            return;
          }
          clearWalletUnsyncedIncluded(bound.accountId, included);
          finalizeWalletGuestClaim(bound.accountId, fitted.leftover);
        } else {
          if (explorerSessionCannotFit(loadResearchWallet(), sessionInput)) {
            setFullMessage(WALLET_FULL_MESSAGE);
            toast.error(WALLET_FULL_MESSAGE);
            return;
          }
          saveExplorerSessionToWallet(sessionInput);
          if (!walletHasExplorerSessionItems(loadResearchWallet(), sessionInput)) {
            setFullMessage(WALLET_FULL_MESSAGE);
            toast.error(WALLET_FULL_MESSAGE);
            return;
          }
          if (props.doctors?.length) {
            trackMarketplaceEvent('wallet_save_doctor', { count: props.doctors.length });
          }
          if (props.drugs?.length) {
            trackMarketplaceEvent('wallet_save_drug', { count: props.drugs.length });
          }
          trackMarketplaceEvent('wallet_save_plan', { type: 'session' });
        }
      } else if (mi?.user && props.mode === 'plan') {
        const started = captureAccountFlight();
        const bound = await bindSignedInWriteForFlight(started, mi.user.id);
        if (!bound.ok) {
          toast.error(bound.error || 'Could not store in My Insurance');
          return;
        }
        const read = await getResearchWalletCloudAction();
        const listedId = read.ok ? read.accountId : null;
        if (!read.ok || !cloudReadMatchesTab(started, listedId)) {
          toast.error(read.ok ? 'Could not store in My Insurance' : read.error);
          return;
        }
        const current = mergeSignedInWalletFromGuest(bound.accountId, read.payload);
        if (walletCannotFitPlan(current.wallet, props.plan)) {
          setFullMessage(WALLET_FULL_MESSAGE);
          toast.error(WALLET_FULL_MESSAGE);
          return;
        }
        const replaced = saveResearchWallet(current.wallet, {
          preserveUpdatedAt: current.hadCloud,
          skipUnsynced: true,
        });
        if (!replaced.ok) {
          toast.error(replaced.error);
          return;
        }
        upsertWalletPlan(props.plan);
        if (!walletHasPlan(loadResearchWallet(), props.plan)) {
          setFullMessage(WALLET_FULL_MESSAGE);
          toast.error(WALLET_FULL_MESSAGE);
          return;
        }
        trackMarketplaceEvent('wallet_save_plan', { planId: props.plan.planId });
        const included = snapshotWalletUnsynced(bound.accountId);
        const fitted = mergeSignedInWalletFromGuest(bound.accountId, read.payload);
        const localSave = saveResearchWallet(fitted.wallet, {
          preserveUpdatedAt: fitted.hadCloud,
          skipUnsynced: true,
        });
        if (!localSave.ok) {
          toast.error(localSave.error);
          return;
        }
        const cloudSave = await saveResearchWalletCloudAction(fitted.wallet, bound.accountId);
        if (!cloudSave.ok) {
          toast.error(cloudSave.error || 'Could not store in My Insurance');
          return;
        }
        clearWalletUnsyncedIncluded(bound.accountId, included);
        finalizeWalletGuestClaim(bound.accountId, fitted.leftover);
      } else if (props.mode === 'plan') {
        if (walletPlanWouldExceedCap(props.plan)) {
          setFullMessage(WALLET_FULL_MESSAGE);
          toast.error(WALLET_FULL_MESSAGE);
          return;
        }
        upsertWalletPlan(props.plan);
        if (!walletHasPlan(loadResearchWallet(), props.plan)) {
          setFullMessage(WALLET_FULL_MESSAGE);
          toast.error(WALLET_FULL_MESSAGE);
          return;
        }
        trackMarketplaceEvent('wallet_save_plan', { planId: props.plan.planId });
      }

      setSaved(true);
      toast.success('Saved to My Insurance research wallet', {
        description: mi?.user
          ? 'Stored in the My Insurance workspace when cloud is available. My TrustHub sync is off.'
          : 'On this device — sign in with magic link to restore on another device',
        action: {
          label: 'Open wallet',
          onClick: () => {
            window.location.href = '/my-insurance';
          },
        },
      });
    } finally {
      setSaving(false);
    }
  }

  const size = props.size ?? 'sm';
  const label =
    props.label ||
    (props.mode === 'plan' ? 'Save plan to wallet' : 'Save research to wallet');

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="outline"
        size={size}
        className={cn(
          'gap-1.5 border-[#0284C7]/30 bg-white text-[#0A2540] hover:bg-[#E0F2FE]',
          props.className
        )}
        disabled={saving || saved}
        onClick={() => void handleSave()}
      >
        {saving ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : saved ? (
          <Check className="h-3.5 w-3.5 text-[#0284C7]" />
        ) : (
          <BookmarkPlus className="h-3.5 w-3.5" />
        )}
        {saved ? 'Saved to wallet' : saving ? 'Saving…' : label}
      </Button>
      {fullMessage ? (
        <p className="text-sm text-rose-700">{fullMessage}</p>
      ) : null}
    </div>
  );
}
