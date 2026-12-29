import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { buildMetadata } from '@/lib/seo/metadata';
import { getMyInsuranceDashboardData } from '@/actions/my-insurance';
import { getInsuranceAccountCountsAction } from '@/actions/account';
import { MyInsuranceDashboard } from '@/components/my-insurance/my-insurance-dashboard';
import { HandoffStatusBanner } from '@/components/my-insurance/handoff-status-banner';
import { TrustMark } from '@/components/network/trust-mark';
import { AccountActivitySummary } from '@/components/my-insurance/account-activity-summary';
import { ReturnToMyTrustHub } from '@/components/my-insurance/return-to-my-trusthub';
import { presentInsuranceAccountActivity } from '@/lib/my-insurance/account-activity';
import { centralReturnRuntime, safeCentralReturn } from '@/lib/my-insurance/central-return';

export const metadata: Metadata = buildMetadata({
  title: 'My Insurance — Insurance HQ',
  description:
    'Private coverage research wallet on Insurance Trust Hub. Works without signing in. Research only — not a public directory page.',
  path: '/my-insurance',
  noIndex: true,
});

type PageProps = {
  searchParams: Promise<{
    mth_return?: string | string[];
  }>;
};

function firstQuery(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function MyInsurancePage({ searchParams }: PageProps) {
  const params = await searchParams;
  const runtime = centralReturnRuntime();
  const centralReturn = safeCentralReturn(firstQuery(params.mth_return), runtime);
  const data = await getMyInsuranceDashboardData();
  let accountCounts = null;
  if (data?.userId) {
    try {
      accountCounts = await getInsuranceAccountCountsAction(data.userId);
    } catch {
      accountCounts = null;
    }
  }

  return (
    <div className="border-b border-slate-200/80 bg-gradient-to-b from-white via-slate-50 to-[#E0F2FE]/30">
      <div className="container mx-auto max-w-3xl px-4 py-10 md:py-14">
        <ReturnToMyTrustHub href={centralReturn} runtime={runtime} />
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#0284C7]">
          Insurance Trust Hub
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 md:text-4xl">
          My Insurance
        </h1>
        <p className="mt-2 text-sm font-medium text-[#0284C7]">Specialist workspace</p>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-slate-600">
          Saved agencies and saved tool results stay on this device. My TrustHub is the consumer
          account. This workspace is not a separate account, and sync to My TrustHub is off.
          Contents are private research, not leads.
        </p>
        <p className="mt-3 text-sm text-slate-600">
          <Link href="/my-trusthub" className="font-medium text-[#0284C7] hover:underline">
            My TrustHub account
          </Link>
        </p>
        <p className="mt-2 text-xs text-slate-500">
          Research only · Not an endorsement · Not a claims portal · Part of the Ask Trust Hub
          network
        </p>
        <div className="mt-2">
          <TrustMark />
        </div>
        <Suspense fallback={null}>
          <div className="mt-4">
            <HandoffStatusBanner />
          </div>
        </Suspense>
        <p className="mt-3 text-sm text-slate-500">
          <Link href="/directory?verified=true" className="font-medium text-[#0284C7] hover:underline">
            Directory
          </Link>
          {' · '}
          <Link href="/hubs" className="font-medium text-[#0284C7] hover:underline">
            Health hubs
          </Link>
          {' · '}
          <Link href="/calculators" className="font-medium text-[#0284C7] hover:underline">
            Calculators
          </Link>
          {' · '}
          <Link href="/tools" className="font-medium text-[#0284C7] hover:underline">
            Tools
          </Link>
          {' · '}
          <Link
            href="/tools/aca-plan-explorer"
            className="font-medium text-[#0284C7] hover:underline"
          >
            Plan Explorer
          </Link>
        </p>

        {data?.userId ? (
          <div className="mt-8">
            <AccountActivitySummary metrics={presentInsuranceAccountActivity(accountCounts)} />
          </div>
        ) : null}

        <div className="mt-8">
          <MyInsuranceDashboard initial={data} />
        </div>
      </div>
    </div>
  );
}
