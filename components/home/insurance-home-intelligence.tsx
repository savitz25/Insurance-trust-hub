import Link from "next/link";
import { BadgeCheck, Building2, HeartPulse, ShieldPlus } from "lucide-react";
import { ZipSearch } from "@/components/zip-search";
import { InsuranceSpecialistSearchShell } from "@/components/specialist-search/insurance-specialist-search-shell";
import { HomeIntelEvents } from "./home-intel-events";
import {
  PUBLISHED_STATE_COUNT,
  PUBLISHED_STATES,
} from "@/lib/home/published-states";
import type { InsuranceHomeIntelV1 } from "@/lib/national/home-intel";
import type { InsuranceNetworkMetricsV1 } from "@/lib/metrics/insurance-network-metrics-v1";
import { buildInsuranceHomepageEvidenceInventory } from "@/lib/metrics/insurance-home-evidence-inventory";

/**
 * Consumer-first homepage (INS-THUNDERSTORM-001D-HOME).
 * Search plus four existing journeys, a few dated headline counts, and links
 * to every published state. The full statistical inventory, trace details and
 * publication limits live on /research.
 */

const JOURNEYS = [
  {
    title: "Check an insurance license",
    body: "Find the official state lookup for an agent or agency license.",
    href: "/tools/license-verification",
    cta: "Check a license",
    Icon: BadgeCheck,
  },
  {
    title: "Find an insurance agency",
    body: "Browse public agency listings by ZIP code or state.",
    href: "/directory",
    cta: "Find an agency",
    Icon: Building2,
  },
  {
    title: "Explore health insurance",
    body: "Research ACA Marketplace plans and coverage in your state.",
    href: "/marketplace",
    cta: "Explore health insurance",
    Icon: HeartPulse,
  },
  {
    title: "Research Medicare",
    body: "Compare Medicare plan and contract information by state.",
    href: "/medicare",
    cta: "Research Medicare",
    Icon: ShieldPlus,
  },
] as const;

const HEADLINE_KEYS = [
  "insurance_agencies",
  "licensed_insurance_companies",
  "credential_observations",
] as const;

/** Homepage wording for a headline; the underlying measure is unchanged. */
const HEADLINE_LABELS: Partial<Record<string, string>> = {
  insurance_agencies: "Agency records in our research graph (before license-type filtering)",
};

/** Source records older than this are disclosed as stale. */
export const STALE_RECORD_DAYS = 90;

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Source-record retrieval and summary generation are different clocks.
 * Uses the oldest stored retrieval among the headline rows.
 */
export function describeRecordDates(
  retrievedAt: Array<string | null>,
  generatedAt: string,
  now: number,
): { line: string; stale: boolean; ageDays: number | null; staleNotice: string | null } {
  const times = retrievedAt
    .map((iso) => (iso ? new Date(iso).getTime() : Number.NaN))
    .filter((time) => Number.isFinite(time));
  const summary = formatDate(generatedAt);
  if (!times.length) {
    return { line: `Summary generated ${summary}.`, stale: false, ageDays: null, staleNotice: null };
  }
  const oldest = Math.min(...times);
  const ageDays = Math.floor((now - oldest) / 86_400_000);
  const stale = ageDays > STALE_RECORD_DAYS;
  return {
    line: `Records retrieved ${formatDate(new Date(oldest).toISOString())}; summary generated ${summary}.`,
    stale,
    ageDays,
    staleNotice: stale
      ? `These records are more than ${STALE_RECORD_DAYS} days old (${ageDays} days since retrieval); current figures may differ.`
      : null,
  };
}

export function InsuranceHomeIntelligence({
  intel,
  metrics,
}: {
  intel: InsuranceHomeIntelV1;
  metrics: InsuranceNetworkMetricsV1;
}) {
  const inventory = buildInsuranceHomepageEvidenceInventory(metrics);
  const headlines = HEADLINE_KEYS.map((key) => inventory.find((row) => row.key === key)).filter(
    (row): row is NonNullable<typeof row> => Boolean(row),
  );
  const dates = describeRecordDates(
    headlines.map((row) => row.retrievedAt ?? null),
    metrics.generatedAt,
    Date.now(),
  );
  return (
    <main
      className="overflow-x-clip bg-white text-slate-800"
      data-hub="insurance"
      data-home-intel={intel.version}
    >
      <HomeIntelEvents />
      <section className="border-b border-slate-200 bg-[linear-gradient(145deg,#fff_0%,#f0f9ff_58%,#e0f2fe_100%)]">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8 lg:py-16">
          <p className="text-xs font-bold uppercase tracking-[.18em] text-sky-700">
            Independent insurance research
          </p>
          <h1 className="mt-3 max-w-4xl text-3xl font-bold tracking-tight text-[#0A2540] sm:text-5xl">
            Research insurance agencies, licenses and coverage before you decide
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-7 sm:text-lg sm:leading-8">
            Look up an agency, agent, insurer or license, built from state
            regulator and federal public records.
          </p>
          <p className="mt-3 font-semibold text-[#0A2540]">
            No paid ranking. No Trust Score. We organize public evidence. You
            decide.
          </p>
          <nav aria-label="Popular research tasks" className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {JOURNEYS.map(({ href, cta, Icon }) => (
              <Link
                key={href}
                href={href}
                data-intel-event="insurance_intel_explore"
                className="inline-flex min-h-11 min-w-0 items-center gap-2 rounded-xl border border-sky-200 bg-white px-3 text-sm font-semibold text-[#0A2540] outline-none hover:border-sky-400 hover:bg-sky-50 focus-visible:ring-2 focus-visible:ring-sky-600"
              >
                <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-sky-700" />
                <span className="min-w-0">{cta}</span>
              </Link>
            ))}
          </nav>
          <div className="mt-6 max-w-5xl">
            <InsuranceSpecialistSearchShell compact />
          </div>
        </div>
      </section>

      <section aria-labelledby="home-journeys-title" className="border-b border-slate-200">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
          <h2 id="home-journeys-title" className="text-2xl font-semibold text-[#0A2540] sm:text-3xl">
            What do you need to do?
          </h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {JOURNEYS.map(({ title, body, href, cta, Icon }) => (
              <li key={href} className="min-w-0">
                <Link
                  href={href}
                  data-intel-event="insurance_intel_explore"
                  className="group flex h-full min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm outline-none transition hover:border-sky-300 hover:shadow-md focus-visible:ring-2 focus-visible:ring-sky-600"
                >
                  <Icon aria-hidden="true" className="h-7 w-7 text-sky-700" />
                  <span className="mt-3 text-lg font-semibold text-[#0A2540]">{title}</span>
                  <span className="mt-1 flex-1 text-sm leading-6 text-slate-600">{body}</span>
                  <span className="mt-4 inline-flex min-h-11 items-center font-semibold text-sky-700 group-hover:underline">
                    {cta} →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-8 max-w-2xl rounded-2xl border border-sky-200 bg-sky-50/60 p-5">
            <p className="font-semibold text-[#0A2540]">Find agencies near you</p>
            <p className="mt-1 text-sm text-slate-600">
              Directory listings are not an endorsement or proof of service area.
            </p>
            <div className="mt-3">
              <ZipSearch />
            </div>
            <Link
              href="/directory"
              data-intel-event="insurance_intel_research_agency"
              className="mt-2 inline-flex min-h-11 items-center font-semibold text-sky-700"
            >
              Search public directory listings →
            </Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="home-metrics-title" className="border-b border-slate-200 bg-[#071f35] text-white">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
          <h2 id="home-metrics-title" className="text-2xl font-semibold sm:text-3xl">
            Built from public records
          </h2>
          <dl className="mt-6 grid gap-px overflow-hidden rounded-2xl bg-slate-700 sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0 bg-[#0A2540] p-5" data-metric-key="published_state_intelligence_pages">
              <dt className="font-semibold text-sky-200">States with published research pages</dt>
              <dd className="mt-1 text-3xl font-semibold tabular-nums">{PUBLISHED_STATE_COUNT}</dd>
            </div>
            {headlines.map((row) => (
              <div key={row.key} className="min-w-0 bg-[#0A2540] p-5" data-metric-key={row.key}>
                <dt className="font-semibold text-sky-200">{HEADLINE_LABELS[row.key] ?? row.label}</dt>
                <dd className="mt-1 break-words text-3xl font-semibold tabular-nums">{row.display}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 max-w-3xl text-sm text-slate-300">
            {dates.line}{" "}
            {dates.stale ? (
              <strong className="font-semibold text-amber-200" data-records-stale>
                {dates.staleNotice}{" "}
              </strong>
            ) : null}
            Each figure counts a
            different kind of record and they are not added together. The
            state count reflects pages published today.
          </p>
          <Link
            href="/research"
            data-intel-event="insurance_intel_explore"
            className="mt-3 inline-flex min-h-11 items-center font-semibold text-sky-300 hover:underline"
          >
            See every measure, its sources and limits →
          </Link>
        </div>
      </section>

      <section id="states" aria-labelledby="home-states-title" className="border-b border-slate-200">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
          <h2 id="home-states-title" className="text-2xl font-semibold text-[#0A2540] sm:text-3xl">
            Research by state
          </h2>
          <p className="mt-2 max-w-3xl text-slate-600">
            Each state page is built from that state&rsquo;s own regulator sources.
          </p>
          <ul className="mt-5 flex flex-wrap gap-2">
            {PUBLISHED_STATES.map((state) => (
              <li key={state.slug}>
                <Link
                  href={state.href}
                  data-intel-event="insurance_intel_state_click"
                  className="inline-flex min-h-11 items-center rounded-full border border-slate-200 px-4 text-sm font-medium text-[#0A2540] hover:border-sky-300 hover:bg-sky-50"
                >
                  {state.name}
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href="/states"
            data-intel-event="insurance_intel_explore"
            className="mt-4 inline-flex min-h-11 items-center font-semibold text-sky-700 hover:underline"
          >
            Explore all {PUBLISHED_STATE_COUNT} states →
          </Link>
        </div>
      </section>

      <section className="bg-slate-50">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
          <p className="max-w-3xl text-sm leading-6 text-slate-600">
            Public records support your research; they are not a verdict. A
            license is not an endorsement, and a complaint is not a proven
            violation.{" "}
            <Link href="/methodology" className="font-semibold text-sky-700 hover:underline">
              How we research
            </Link>
            {" · "}
            <Link href="/research" className="font-semibold text-sky-700 hover:underline">
              Research inventory
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
