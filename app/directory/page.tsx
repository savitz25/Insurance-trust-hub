import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SearchFilters } from '@/components/search-filters';
import { DirectoryControls } from '@/components/directory-controls';
import { DirectoryPagination } from '@/components/directory-pagination';
import { ProviderCard } from '@/components/provider-card';
import { DisclaimerBanner } from '@/components/disclaimer-banner';
import { searchProviders } from '@/lib/providers/queries';
import type { ProviderFilters } from '@/types/provider';
import { buildMetadata } from '@/lib/seo/metadata';
import type { Provider } from '@/types/provider';
import type { InsuranceType, Specialty } from '@/lib/constants';
import { cn } from '@/lib/utils';
import { NetworkBelongingLine } from '@/components/network/network-belonging-line';
import {
  EmptyCoveragePanel,
  NAIC_CONSUMER_URL,
  DOI_PATHWAY_HREF,
} from '@/components/research/empty-coverage-panel';
import {
  LIVE_DIRECTORY_STATES,
  classifyDirectoryEmpty,
  directoryEmptyCopy,
} from '@/lib/research/empty-inventory';
import { loadDirectoryLaunchNav } from '@/lib/directory/launch-nav-counts';
import { shouldShowDirectoryCountEntry } from '@/lib/directory/count-visibility';
import { DirectorySpecialtyChips } from '@/components/directory-specialty-chips';
import {
  DirectoryHubCountRow,
  DirectoryStateCountChip,
} from '@/components/directory-count-entry';
import { unavailableCount, type HeadCount } from '@/lib/dfs/provider-count';
import { HeadCountValue } from '@/components/head-count-value';
import {
  getDirectoryStateIntro,
  regulatorHasLoaSpecialtyTags,
} from '@/lib/regulators/labels';
import { parseHubLoaFilter } from '@/components/hub-specialty-filter';
import {
  DIRECTORY_PAGE_SIZE,
  parseDirectoryPage,
  directoryTotalPages,
  clampDirectoryPage,
} from '@/lib/directory/params';
import { looksLikeZip, resolveDirectoryZip } from '@/lib/directory/zip-geo';
import { SearchResultsBeacon } from '@/components/analytics/search-results-beacon';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = buildMetadata({
  title: 'Insurance Agency Directory — Verified Research Listings (FL · TX · OH)',
  description:
    'Browse verified insurance agency research listings for Florida (DFS), Texas (TDI), and Ohio (ODI). Independent research — re-check state licensing before you enroll.',
  path: '/directory',
});

interface DirectoryPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function getParam(params: Record<string, string | string[] | undefined>, key: string): string {
  const val = params[key];
  return Array.isArray(val) ? val[0] ?? '' : val ?? '';
}

function sortProviders(providers: Provider[], sort: string, query: string): Provider[] {
  const sorted = [...providers];
  switch (sort) {
    case 'reviews':
      return sorted.sort((a, b) => b.review_count - a.review_count);
    case 'relevance':
      if (!query) return sorted;
      const q = query.toLowerCase();
      return sorted.sort((a, b) => {
        const score = (p: Provider) =>
          (p.name.toLowerCase().includes(q) ? 3 : 0) +
          (p.city.toLowerCase().includes(q) ? 2 : 0) +
          (p.specialties.some((s) => s.toLowerCase().includes(q)) ? 1 : 0);
        return score(b) - score(a);
      });
    case 'rating':
      return sorted.sort((a, b) => b.rating - a.rating);
    case 'name':
    default:
      return sorted.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  }
}

export default async function DirectoryPage({ searchParams }: DirectoryPageProps) {
  const params = await searchParams;
  const insuranceContext = getParam(params,'insuranceContext').split(',').filter(x=>['homeowner','homeowners','auto','life','health','medicare'].includes(x)).slice(0,6);
  const requestedPlace = getParam(params,'requestedPlace').slice(0,120);
  const rawQuery = getParam(params, 'q');
  const zipParam = getParam(params, 'zip') || (looksLikeZip(rawQuery) ? rawQuery : '');
  const zipGeo = resolveDirectoryZip(zipParam);
  const query = looksLikeZip(rawQuery) ? '' : rawQuery;
  const state = getParam(params, 'state') || zipGeo?.stateCode || '';
  const typeRaw = getParam(params, 'type');
  const typeTokens = typeRaw
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  const type = (
    typeTokens.length === 1 && !typeTokens[0]!.includes(',')
      ? typeTokens[0]
      : ''
  ) as InsuranceType | '';
  const loaAlias = parseHubLoaFilter(getParam(params, 'loa'));
  const loaSpecialtyMap: Record<string, Specialty> = {
    health: 'Health',
    life: 'Life',
    pc: 'Property & Casualty',
    personal: 'Personal Lines',
    agency: 'Agency',
    title: 'Title',
    adjuster: 'Public Adjuster',
  };
  const wantHealthLoa =
    typeTokens.includes('health') ||
    typeTokens.includes('medicare') ||
    getParam(params, 'specialty') === 'Health';
  const specialty = (getParam(params, 'specialty') ||
    (loaAlias !== 'all' ? loaSpecialtyMap[loaAlias] ?? '' : '') ||
    (wantHealthLoa && zipGeo ? 'Health' : '')) as Specialty | '';
  // Phase 11A — public directory is always verified research (legacy verified=false ignored)
  const verifiedOnly = getParam(params, 'verified') !== 'false';
  const hasAppointmentSnapshot = state === 'FL' && getParam(params, 'appointments') === 'true';
  const minRating = getParam(params, 'minRating');
  const sort = getParam(params, 'sort') || 'name';
  const view = getParam(params, 'view') || 'grid';
  const requestedPage = parseDirectoryPage(getParam(params, 'page'));
  const serverSort =
    sort === 'rating' || sort === 'reviews' ? sort : ('name' as const);
  const pageSize = zipGeo ? 48 : DIRECTORY_PAGE_SIZE;
  const directorySearched = Boolean(
    rawQuery.trim() || getParam(params, 'state') || type || specialty || zipParam || hasAppointmentSnapshot || minRating,
  );

  const searchArgs = (specialtyOverride?: Specialty | ''): ProviderFilters => ({
    query: query || undefined,
    state: state || undefined,
    zip: zipGeo?.zip,
    launchCountyId: zipGeo?.launchCounty?.id,
    insuranceType: type || undefined,
    specialty: (specialtyOverride ?? specialty) || undefined,
    verifiedOnly: true,
    hasAppointmentSnapshot,
    minRating: minRating ? Number(minRating) : undefined,
    sort: serverSort,
    limit: pageSize,
    offset: (requestedPage - 1) * pageSize,
  });

  let loaFallback = false;
  if (zipParam && !zipGeo) {
    return (
      <>
        {directorySearched ? <SearchResultsBeacon surface="directory" success={false} state={state} /> : null}
        <section className="mx-auto max-w-3xl p-6"><h1 className="text-2xl font-semibold">ZIP location needs clarification</h1><p>This ZIP is not resolved by the maintained directory location reference. No nationwide or state results were substituted.</p><form action="/directory" className="mt-4 flex flex-wrap gap-3"><input type="hidden" name="insuranceContext" value={insuranceContext.join(',')}/><input type="hidden" name="requestedPlace" value={requestedPlace}/><label>ZIP<input name="zip" defaultValue={zipParam} maxLength={5} pattern="[0-9]{5}" required className="min-h-11 rounded border px-3"/></label><button className="min-h-11 rounded border px-4">Update ZIP</button></form></section>
      </>
    );
  }
  let initial: {providers:Provider[];total:number;totalApproximate?:boolean};
  try { initial=await searchProviders(searchArgs()); }
  catch {
    return (
      <>
        {directorySearched ? <SearchResultsBeacon surface="directory" success={false} state={state} /> : null}
        <section className="mx-auto max-w-3xl p-6"><h1 className="text-2xl font-semibold">Directory source temporarily unavailable</h1><p>The recorded-address lookup could not complete. This is not a finding of zero listings.</p><Link href={`/directory?${new URLSearchParams({zip:zipParam,insuranceContext:insuranceContext.join(','),requestedPlace})}`} className="mt-4 inline-flex min-h-11 items-center underline">Retry this directory request</Link></section>
      </>
    );
  }
  let {providers:rawProviders,total,totalApproximate=false}=initial;

  if (!zipParam && zipGeo && specialty && total === 0) {
    const retryLocal = await searchProviders(searchArgs(''));
    if (retryLocal.total > 0) {
      rawProviders = retryLocal.providers;
      total = retryLocal.total;
      totalApproximate = retryLocal.totalApproximate ?? false;
      loaFallback = true;
    }
  }

  const totalPages = directoryTotalPages(total, pageSize);
  const page = clampDirectoryPage(requestedPage, totalPages);
  if (page !== requestedPage && total > 0) {
    const retry = await searchProviders({
      ...searchArgs(loaFallback ? '' : specialty),
      offset: (page - 1) * pageSize,
    });
    rawProviders = retry.providers;
    total = retry.total;
    totalApproximate = retry.totalApproximate ?? false;
  }

  const providers = sortProviders(rawProviders, sort, query);
  const isList = view === 'list';
  const skipLaunchFanout = Boolean(zipGeo || zipParam);
  const missed: HeadCount = unavailableCount();
  const nav = skipLaunchFanout ? null : await loadDirectoryLaunchNav();
  const flCount = nav?.states.FL ?? missed;
  const txCount = nav?.states.TX ?? missed;
  const ohCount = nav?.states.OH ?? missed;
  const ncCount = nav?.states.NC ?? missed;
  const nvCount = nav?.states.NV ?? missed;
  const vtCount = nav?.states.VT ?? missed;
  const maCount = nav?.states.MA ?? missed;
  const msCount = nav?.states.MS ?? missed;
  const njCount = nav?.states.NJ ?? missed;
  const showFlNav = Boolean(nav) && shouldShowDirectoryCountEntry(flCount);
  const showTxNav = Boolean(nav) && shouldShowDirectoryCountEntry(txCount);
  const showOhNav = Boolean(nav) && shouldShowDirectoryCountEntry(ohCount);
  const showNcNav = Boolean(nav) && shouldShowDirectoryCountEntry(ncCount);
  const showNvNav = Boolean(nav) && shouldShowDirectoryCountEntry(nvCount);
  const showVtNav = Boolean(nav) && shouldShowDirectoryCountEntry(vtCount);
  const showMaNav = Boolean(nav) && shouldShowDirectoryCountEntry(maCount);
  const showMsNav = Boolean(nav) && shouldShowDirectoryCountEntry(msCount);
  const showNjNav = Boolean(nav) && shouldShowDirectoryCountEntry(njCount);
  const launchRows = nav?.rows.fl ?? [];
  const txHubRows = nav?.rows.tx ?? [];
  const ohHubRows = nav?.rows.oh ?? [];
  const njHubRows = nav?.rows.nj ?? [];
  const ncHubRows = nav?.rows.nc ?? [];
  const nvHubRows = nav?.rows.nv ?? [];
  const vtHubRows = nav?.rows.vt ?? [];
  const maHubRows = nav?.rows.ma ?? [];
  const msHubRows = nav?.rows.ms ?? [];
  const browsingTx = state === 'TX';
  const browsingOh = state === 'OH';
  const browsingNj = state === 'NJ';
  const browsingNc = state === 'NC';
  const browsingNv = state === 'NV';
  const browsingVt = state === 'VT';
  const browsingMa = state === 'MA';
  const browsingMs = state === 'MS';
  const browsingFl = state === 'FL';
  const browsingAllVerified = !state;
  const neutralProducerBrowse = state.toUpperCase() === 'MS' || state.toUpperCase() === 'VT';

  const filterParams: Record<string, string> = {};
  if (query) filterParams.q = query;
  if (zipGeo?.zip) filterParams.zip = zipGeo.zip;
  if(insuranceContext.length)filterParams.insuranceContext=insuranceContext.join(',');
  if(requestedPlace)filterParams.requestedPlace=requestedPlace;
  if (state) filterParams.state = state;
  if (type) filterParams.type = type;
  if (specialty) filterParams.specialty = specialty;
  if (minRating) filterParams.minRating = minRating;
  if (sort && sort !== 'name') filterParams.sort = sort;
  if (view && view !== 'grid') filterParams.view = view;
  if (hasAppointmentSnapshot) filterParams.appointments = 'true';

  const emptyVariant = classifyDirectoryEmpty({
    zipRaw: zipParam || undefined,
    zipResolved: Boolean(zipGeo),
    launchCounty: Boolean(zipGeo?.launchCounty),
    liveState: Boolean(state && LIVE_DIRECTORY_STATES.has(state.toUpperCase())),
  });
  const emptyCopy = directoryEmptyCopy({
    variant: emptyVariant,
    zipRaw: zipParam || undefined,
    zipLabel: zipGeo?.displayLabel,
    state: state || undefined,
    specialty: specialty || undefined,
    query: query || undefined,
  });

  return (
    <div className="container mx-auto px-4 py-10 md:py-14">
      <div className="max-w-3xl mb-10">
        <h1 className="section-heading">
          {neutralProducerBrowse ? 'Insurance producer entity directory' : 'Insurance agency directory'}
        </h1>
        <NetworkBelongingLine align="left" className="mt-2" />
        <p className="mt-3 text-muted-foreground leading-relaxed">
          {zipGeo
            ? `Listings with recorded address ZIP ${zipGeo.zip}. This is a public directory, not a canonical regulatory-identity or service-area search.`
            : getDirectoryStateIntro(state)}
        </p>
        {requestedPlace ? <p className="mt-3 text-sm">Original requested place: {requestedPlace}. The selected ZIP is the executed directory scope; this does not establish coverage of the original city or a service area.</p>:null}
        {insuranceContext.length ? <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm">Requested insurance context: {insuranceContext.join(', ')}. These listings are not filtered by that product, official LOA or appointment. Contact/verify the source identity separately.</p>:null}
        {zipGeo?.hubHref ? (
          <p className="mt-2 text-sm text-muted-foreground">
            Prefer the county hub:{' '}
            <Link
              href={zipGeo.hubHref}
              className="font-semibold text-primary underline-offset-2 hover:underline"
            >
              {zipGeo.countyName || zipGeo.stateName} verified listings
            </Link>
            .
          </p>
        ) : null}
        {loaFallback ? (
          <p className="mt-2 text-sm text-muted-foreground">
            This extract does not reliably tag Health / Medicare lines of authority for every
            local agency. Showing the verified local list instead of an empty specialty filter.
          </p>
        ) : null}
        <p className="mt-2 text-sm text-muted-foreground">
          <Link href="/my-insurance" className="font-semibold text-primary underline-offset-2 hover:underline">
            {neutralProducerBrowse ? 'Save producer entities to My Insurance' : 'Save agencies to My Insurance'}
          </Link>{' '}
          to build a research shortlist (guest-saved on this device).
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          {neutralProducerBrowse ? 'Licensed producer entity not shown?' : 'Licensed agency not shown?'}{' '}
          <Link href="/claim-listing" className="font-semibold text-primary underline-offset-2 hover:underline">
            Request a listing
          </Link>
          . We publish only after an official state license check. Not paid placement.
        </p>
        <div className="mt-4 flex flex-wrap gap-2" role="navigation" aria-label="Verified state filters">
          {showFlNav ? (
            <DirectoryStateCountChip
              href="/directory?state=FL&verified=true"
              label="Florida (DFS)"
              count={flCount}
              active={browsingFl}
            />
          ) : null}
          {showTxNav ? (
            <DirectoryStateCountChip
              href="/directory?state=TX&verified=true"
              label="Texas (TDI)"
              count={txCount}
              active={browsingTx}
            />
          ) : null}
          {showOhNav ? (
            <DirectoryStateCountChip
              href="/directory?state=OH&verified=true"
              label="Ohio (ODI)"
              count={ohCount}
              active={browsingOh}
            />
          ) : null}
          {showVtNav ? (
            <DirectoryStateCountChip
              href="/directory?state=VT&verified=true"
              label="Vermont (VT DFR)"
              count={vtCount}
              active={browsingVt}
            />
          ) : null}
          {showMaNav ? (
            <DirectoryStateCountChip
              href="/directory?state=MA&verified=true"
              label="Massachusetts (MA DOI)"
              count={maCount}
              active={browsingMa}
            />
          ) : null}
          {showMsNav ? (
            <DirectoryStateCountChip
              href="/directory?state=MS&verified=true"
              label="Mississippi (MID)"
              count={msCount}
              active={browsingMs}
            />
          ) : null}
          {showNvNav ? (
            <DirectoryStateCountChip
              href="/directory?state=NV&verified=true"
              label="Nevada (NV DOI)"
              count={nvCount}
              active={browsingNv}
            />
          ) : null}
          {showNcNav ? (
            <DirectoryStateCountChip
              href="/directory?state=NC&verified=true"
              label="North Carolina (NC DOI)"
              count={ncCount}
              active={browsingNc}
            />
          ) : null}
          <Link
            href="/directory?verified=true"
            className={
              browsingAllVerified
                ? 'inline-flex rounded-full border border-primary bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground'
                : 'inline-flex rounded-full border px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:border-primary/40'
            }
          >
            All verified
          </Link>
          {showNjNav ? (
            <DirectoryStateCountChip
              href="/directory?state=NJ&verified=true"
              label="New Jersey (DOBI)"
              count={njCount}
              active={browsingNj}
              inactiveTone="muted"
            />
          ) : null}
        </div>
        {showMaNav ? (
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Massachusetts launch hubs
              <span className="ml-2 font-normal normal-case tracking-normal">
                · <HeadCountValue count={maCount} /> verified MA listings
              </span>
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {maHubRows.filter((row) => shouldShowDirectoryCountEntry(row.total))
                .map((row) => (
                <li key={row.key}>
                  <DirectoryHubCountRow
                    href={row.hubHref}
                    displayName={row.displayName}
                    count={row.total}
                    kind={row.kind}
                  />
                </li>
              ))}
              <li>
                <Link
                  href="/directory?state=MA&verified=true"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40"
                >
                  Browse MA directory
                </Link>
              </li>
              <li>
                <Link
                  href="/hubs/massachusetts"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40"
                >
                  All Massachusetts hubs
                </Link>
              </li>
            </ul>
          </div>
        ) : null}
        {showMsNav ? (
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Mississippi launch hubs
              <span className="ml-2 font-normal normal-case tracking-normal">
                · <HeadCountValue count={msCount} /> verified MS listings
              </span>
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {msHubRows.filter((row) => shouldShowDirectoryCountEntry(row.total))
                .map((row) => (
                <li key={row.key}>
                  <DirectoryHubCountRow
                    href={row.hubHref}
                    displayName={row.displayName}
                    count={row.total}
                    kind={row.kind}
                  />
                </li>
              ))}
              <li>
                <Link
                  href="/directory?state=MS&verified=true"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40"
                >
                  Browse MS directory
                </Link>
              </li>
              <li>
                <Link
                  href="/hubs/mississippi"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40"
                >
                  All Mississippi hubs
                </Link>
              </li>
            </ul>
          </div>
        ) : null}
        {showVtNav ? (
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Vermont launch hubs
              <span className="ml-2 font-normal normal-case tracking-normal">
                · <HeadCountValue count={vtCount} /> verified VT listings
              </span>
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {vtHubRows.filter((row) => shouldShowDirectoryCountEntry(row.total))
                .map((row) => (
                <li key={row.key}>
                  <DirectoryHubCountRow
                    href={row.hubHref}
                    displayName={row.displayName}
                    count={row.total}
                    kind={row.kind}
                  />
                </li>
              ))}
              <li>
                <Link
                  href="/directory?state=VT&verified=true"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40"
                >
                  Browse VT directory
                </Link>
              </li>
              <li>
                <Link
                  href="/hubs/vermont"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40"
                >
                  All Vermont hubs
                </Link>
              </li>
            </ul>
          </div>
        ) : null}
        {showNvNav ? (
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Nevada launch hubs
              <span className="ml-2 font-normal normal-case tracking-normal">
                · <HeadCountValue count={nvCount} /> verified NV listings
              </span>
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {nvHubRows.filter((row) => shouldShowDirectoryCountEntry(row.total))
                .map((row) => (
                <li key={row.key}>
                  <DirectoryHubCountRow
                    href={row.hubHref}
                    displayName={row.displayName}
                    count={row.total}
                    kind={row.kind}
                  />
                </li>
              ))}
              <li>
                <Link
                  href="/directory?state=NV&verified=true"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40"
                >
                  Browse NV directory
                </Link>
              </li>
              <li>
                <Link
                  href="/hubs/nevada"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40"
                >
                  All Nevada hubs
                </Link>
              </li>
            </ul>
          </div>
        ) : null}
        {showNcNav ? (
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              North Carolina launch hubs
              <span className="ml-2 font-normal normal-case tracking-normal">
                · <HeadCountValue count={ncCount} /> verified NC listings
              </span>
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {ncHubRows.filter((row) => shouldShowDirectoryCountEntry(row.total))
                .map((row) => (
                <li key={row.key}>
                  <DirectoryHubCountRow
                    href={row.hubHref}
                    displayName={row.displayName}
                    count={row.total}
                    kind={row.kind}
                  />
                </li>
              ))}
              <li>
                <Link
                  href="/directory?state=NC&verified=true"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40"
                >
                  Browse NC directory
                </Link>
              </li>
              <li>
                <Link
                  href="/hubs/north-carolina"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40"
                >
                  All North Carolina hubs
                </Link>
              </li>
              <li>
                <Link
                  href="/guides/north-carolina-aca-marketplace"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40"
                >
                  NC ACA guides
                </Link>
              </li>
            </ul>
          </div>
        ) : null}
        {showNjNav ? (
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              New Jersey launch hubs
              <span className="ml-2 font-normal normal-case tracking-normal">
                · <HeadCountValue count={njCount} /> verified NJ listings
              </span>
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {njHubRows.filter((row) => shouldShowDirectoryCountEntry(row.total))
                .map((row) => (
                <li key={row.key}>
                  <DirectoryHubCountRow
                    href={row.hubHref}
                    displayName={row.displayName}
                    count={row.total}
                    kind={row.kind}
                  />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {showTxNav ? (
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Texas launch hubs
              <span className="ml-2 font-normal normal-case tracking-normal">
                · <HeadCountValue count={txCount} /> verified TX listings
              </span>
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {txHubRows.filter((row) => shouldShowDirectoryCountEntry(row.total))
                .map((row) => (
                <li key={row.key}>
                  <DirectoryHubCountRow
                    href={row.hubHref}
                    displayName={row.displayName}
                    count={row.total}
                    kind={row.kind}
                    appearance={row.kind === 'aggregate' ? 'aggregate-gap' : 'trust-gap'}
                  />
                </li>
              ))}
              <li>
                <Link
                  href="/directory?state=TX&verified=true"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
                >
                  Browse TX directory
                </Link>
              </li>
              <li>
                <Link
                  href="/hubs/texas"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
                >
                  All Texas hubs
                </Link>
              </li>
            </ul>
          </div>
        ) : null}
        {showOhNav ? (
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Ohio launch hubs
              <span className="ml-2 font-normal normal-case tracking-normal">
                · <HeadCountValue count={ohCount} /> verified OH listings
              </span>
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {ohHubRows.filter((row) => shouldShowDirectoryCountEntry(row.total))
                .map((row) => (
                <li key={row.key}>
                  <DirectoryHubCountRow
                    href={row.hubHref}
                    displayName={row.displayName}
                    count={row.total}
                    kind={row.kind}
                  />
                </li>
              ))}
              <li>
                <Link
                  href="/directory?state=OH&verified=true"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
                >
                  Browse OH directory
                </Link>
              </li>
              <li>
                <Link
                  href="/hubs/ohio"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
                >
                  All Ohio hubs
                </Link>
              </li>
            </ul>
          </div>
        ) : null}
        {showFlNav ? (
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Florida launch counties
              <span className="ml-2 font-normal normal-case tracking-normal">
                · <HeadCountValue count={flCount} /> verified FL listings
              </span>
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {launchRows.filter((row) => shouldShowDirectoryCountEntry(row.total))
                .map((row) => (
                <li key={row.key}>
                  <DirectoryHubCountRow
                    href={row.hubHref}
                    displayName={row.displayName}
                    count={row.total}
                    kind={row.kind}
                    appearance={row.kind === 'aggregate' ? 'aggregate' : 'trust'}
                  />
                </li>
              ))}
              <li>
                <Link
                  href="/hubs/florida"
                  className="inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
                >
                  All Florida hubs
                </Link>
              </li>
            </ul>
          </div>
        ) : null}
      </div>

      <div className="grid lg:grid-cols-[280px_1fr] gap-8">
        <aside className="lg:sticky lg:top-24 lg:self-start space-y-4">
          <Suspense fallback={<div className="skeleton h-96 rounded-xl" />}>
            <SearchFilters />
          </Suspense>
        </aside>

        <div>
          {regulatorHasLoaSpecialtyTags(state || null) ? (
            <DirectorySpecialtyChips
              activeSpecialty={specialty}
              searchParams={filterParams}
              className="mb-6 rounded-xl border bg-card p-4"
            />
          ) : (
            <p className="mb-6 rounded-xl border bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
              This state&apos;s source file does not include lines of authority. Specialty chips
              are hidden so we do not invent filters.
            </p>
          )}
          {directorySearched ? (
            <SearchResultsBeacon surface="directory" resultCount={total} success state={state} />
          ) : null}
          <Suspense fallback={null}>
            <DirectoryControls
              total={total}
              showing={providers.length}
              page={page}
              pageSize={pageSize}
              totalApproximate={totalApproximate}
              className="mb-6"
            />
          </Suspense>

          {providers.length === 0 ? (
            <EmptyCoveragePanel
              variant={emptyCopy.variant}
              title={emptyCopy.headline}
              description={emptyCopy.body}
              placeLabel={emptyCopy.placeLabel}
              primarySources={[
                { href: DOI_PATHWAY_HREF, label: 'License verification guide' },
                {
                  href: NAIC_CONSUMER_URL,
                  label: 'NAIC consumer tools',
                  external: true,
                },
              ]}
              widenLinks={[
                ...(zipGeo
                  ? [
                      {
                        href: `/directory?state=${encodeURIComponent(zipGeo.stateCode)}&verified=true`,
                        label: `Browse verified listings in ${zipGeo.stateName} (not exact ZIP ${zipGeo.zip} matches)`,
                      },
                    ]
                  : []),
                ...(zipGeo?.hubHref
                  ? [
                      {
                        href: zipGeo.hubHref,
                        label: `Browse verified ${zipGeo.countyName || zipGeo.stateName} listings (not exact ZIP ${zipGeo.zip} matches)`,
                      },
                    ]
                  : []),
                { href: '/directory?verified=true', label: 'Clear filters / directory home' },
                { href: '/tools', label: 'Research Center' },
                { href: '/claim-listing', label: 'Request a listing' },
                { href: '/tools/coverage-compass', label: 'Coverage Compass' },
                { href: '/guides', label: 'Guides' },
              ]}
              journeyLink={{
                href: 'https://www.movetrusthub.com/verify-dot',
                label: 'Research movers if you’re relocating',
                external: true,
              }}
            />
          ) : (
            <>
              <div
                id="directory-results"
                className={cn(
                  isList
                    ? 'flex flex-col gap-4'
                    : 'grid sm:grid-cols-2 xl:grid-cols-3 gap-5'
                )}
              >
                {providers.map((provider) => (
                  <ProviderCard key={provider.id} provider={provider} />
                ))}
              </div>
              <DirectoryPagination
                page={page}
                totalPages={totalPages}
                total={total}
                pageSize={pageSize}
                searchParams={filterParams}
                totalApproximate={totalApproximate}
              />
            </>
          )}
        </div>
      </div>

      <DisclaimerBanner className="mt-12 rounded-xl border" compact />
    </div>
  );
}
