/**
 * INS-THUNDERSTORM-001C-R1 — count-only directory navigation.
 *
 * Replaces the sequential per-hub inventory reads (select * of verified
 * providers) with the existing structured head counts. Florida county pages
 * keep a county count. Tampa Bay and Orlando directory rows use the metro
 * page and the sum of the counties that page lists. South Florida sums its
 * exclusive county counts. Every other launch hub uses one launch_market_id
 * count for the ids that hub already counts.
 *
 * Wired from the non-ZIP directory nav. ZIP browsing does not call this module.
 * At most DIRECTORY_NAV_MAX_IN_FLIGHT count reads run at once.
 * A source failure stays unavailable. It is never stored or returned as zero.
 * South Florida sums exclusive county ids. Dallas–Fort Worth is one count of
 * its market ids, not a sum of overlapping queries.
 */
import {
  combineHeadCounts,
  isReadyCount,
  unavailableCount,
  type HeadCount,
} from '@/lib/dfs/provider-count';
import {
  flLaunchCountyNavRows,
  launchCountiesForHubSlug,
} from '@/lib/dfs/launch-counties';
import { launchMarketsForHubSlug as txMarkets } from '@/lib/tdi/launch-markets';
import { launchMarketsForHubSlug as ohMarkets } from '@/lib/odi/launch-markets';
import { launchMarketsForHubSlug as ncMarkets } from '@/lib/nc/launch-markets';
import { launchMarketsForHubSlug as nvMarkets } from '@/lib/nv/launch-markets';
import { launchMarketsForHubSlug as vtMarkets } from '@/lib/vt/launch-markets';
import { launchMarketsForHubSlug as maMarkets } from '@/lib/ma/launch-markets';
import { launchMarketsForHubSlug as msMarkets } from '@/lib/ms/launch-markets';
import { launchRegionsForHubSlug as njRegions } from '@/lib/nj/launch-regions';

export const DIRECTORY_LAUNCH_NAV_WIRED = true;
/** Shared cap for state and hub count reads. */
export const DIRECTORY_NAV_MAX_IN_FLIGHT = 4;
/**
 * Bound how long a directory request waits for navigation counts.
 * A timeout leaves the affected entries unavailable. It does not invent zero.
 */
export const DIRECTORY_NAV_READY_TIMEOUT_MS = 12_000;

/** County pages exist for these launch counties, so the county count matches the link. */
export const FL_DIRECTORY_COUNTY_PAGE_IDS = ['miami_dade', 'broward', 'palm_beach', 'duval'] as const;
export const FL_TAMPA_METRO_COUNTY_IDS = ['hillsborough', 'pinellas', 'pasco'] as const;
export const FL_ORLANDO_METRO_COUNTY_IDS = ['orange', 'osceola', 'seminole'] as const;

export type DirectoryNavState = 'FL' | 'TX' | 'OH' | 'NC' | 'NV' | 'VT' | 'MA' | 'MS' | 'NJ';

export type DirectoryNavRow = {
  key: string;
  displayName: string;
  hubSlug: string;
  hubHref: string;
  total: HeadCount;
  kind: 'county' | 'aggregate';
};

export type DirectoryLaunchNav = {
  states: Record<DirectoryNavState, HeadCount>;
  rows: {
    fl: DirectoryNavRow[];
    tx: DirectoryNavRow[];
    oh: DirectoryNavRow[];
    nj: DirectoryNavRow[];
    nc: DirectoryNavRow[];
    nv: DirectoryNavRow[];
    vt: DirectoryNavRow[];
    ma: DirectoryNavRow[];
    ms: DirectoryNavRow[];
  };
};

type CountField = 'launch_county_id' | 'launch_market_id';

type CountJob = {
  key: string;
  state: string;
  field: CountField;
  ids: readonly string[];
};

export type NavCountClient = {
  stateCount: (state: string) => Promise<HeadCount>;
  structuredCount: (state: string, field: CountField, ids: readonly string[]) => Promise<HeadCount>;
};

type RowSpec = Omit<DirectoryNavRow, 'total'> & {
  group: keyof DirectoryLaunchNav['rows'];
  /** One structured count. */
  job?: CountJob;
  /** Sum of county jobs. Used only for the South Florida aggregate. */
  sumJobKeys?: readonly string[];
};

const MARKET_ROWS: Array<Omit<RowSpec, 'job' | 'sumJobKeys'> & { state: DirectoryNavState }> = [
  { group: 'tx', state: 'TX', key: 'houston', displayName: 'Houston', hubSlug: 'houston', hubHref: '/hubs/texas/houston', kind: 'county' },
  { group: 'tx', state: 'TX', key: 'dallas-fort-worth', displayName: 'Dallas–Fort Worth', hubSlug: 'dallas-fort-worth', hubHref: '/hubs/texas/dallas-fort-worth', kind: 'aggregate' },
  { group: 'tx', state: 'TX', key: 'austin', displayName: 'Austin', hubSlug: 'austin', hubHref: '/hubs/texas/austin', kind: 'county' },
  { group: 'tx', state: 'TX', key: 'san-antonio', displayName: 'San Antonio', hubSlug: 'san-antonio', hubHref: '/hubs/texas/san-antonio', kind: 'county' },
  { group: 'oh', state: 'OH', key: 'columbus', displayName: 'Columbus', hubSlug: 'columbus', hubHref: '/hubs/ohio/columbus', kind: 'county' },
  { group: 'oh', state: 'OH', key: 'cleveland', displayName: 'Cleveland', hubSlug: 'cleveland', hubHref: '/hubs/ohio/cleveland', kind: 'county' },
  { group: 'oh', state: 'OH', key: 'cincinnati', displayName: 'Cincinnati', hubSlug: 'cincinnati', hubHref: '/hubs/ohio/cincinnati', kind: 'county' },
  { group: 'oh', state: 'OH', key: 'toledo', displayName: 'Toledo', hubSlug: 'toledo', hubHref: '/hubs/ohio/toledo', kind: 'county' },
  { group: 'oh', state: 'OH', key: 'akron', displayName: 'Akron', hubSlug: 'akron', hubHref: '/hubs/ohio/akron', kind: 'county' },
  { group: 'oh', state: 'OH', key: 'dayton', displayName: 'Dayton', hubSlug: 'dayton', hubHref: '/hubs/ohio/dayton', kind: 'county' },
  { group: 'nj', state: 'NJ', key: 'north-new-jersey', displayName: 'North Jersey', hubSlug: 'north-new-jersey', hubHref: '/hubs/new-jersey/north-new-jersey', kind: 'county' },
  { group: 'nj', state: 'NJ', key: 'central-new-jersey', displayName: 'Central Jersey', hubSlug: 'central-new-jersey', hubHref: '/hubs/new-jersey/central-new-jersey', kind: 'county' },
  { group: 'nj', state: 'NJ', key: 'south-new-jersey', displayName: 'South Jersey', hubSlug: 'south-new-jersey', hubHref: '/hubs/new-jersey/south-new-jersey', kind: 'county' },
  { group: 'nc', state: 'NC', key: 'charlotte', displayName: 'Charlotte', hubSlug: 'charlotte', hubHref: '/hubs/north-carolina/charlotte', kind: 'county' },
  { group: 'nc', state: 'NC', key: 'raleigh', displayName: 'Research Triangle', hubSlug: 'raleigh', hubHref: '/hubs/north-carolina/raleigh', kind: 'county' },
  { group: 'nc', state: 'NC', key: 'greensboro', displayName: 'Greensboro', hubSlug: 'greensboro', hubHref: '/hubs/north-carolina/greensboro', kind: 'county' },
  { group: 'nc', state: 'NC', key: 'wilmington', displayName: 'Wilmington', hubSlug: 'wilmington', hubHref: '/hubs/north-carolina/wilmington', kind: 'county' },
  { group: 'nv', state: 'NV', key: 'las-vegas', displayName: 'Las Vegas', hubSlug: 'las-vegas', hubHref: '/hubs/nevada/las-vegas', kind: 'county' },
  { group: 'nv', state: 'NV', key: 'reno', displayName: 'Reno', hubSlug: 'reno', hubHref: '/hubs/nevada/reno', kind: 'county' },
  { group: 'nv', state: 'NV', key: 'carson-city', displayName: 'Carson City', hubSlug: 'carson-city', hubHref: '/hubs/nevada/carson-city', kind: 'county' },
  { group: 'vt', state: 'VT', key: 'burlington', displayName: 'Burlington', hubSlug: 'burlington', hubHref: '/hubs/vermont/burlington', kind: 'county' },
  { group: 'vt', state: 'VT', key: 'montpelier', displayName: 'Montpelier', hubSlug: 'montpelier', hubHref: '/hubs/vermont/montpelier', kind: 'county' },
  { group: 'vt', state: 'VT', key: 'rutland', displayName: 'Rutland', hubSlug: 'rutland', hubHref: '/hubs/vermont/rutland', kind: 'county' },
  { group: 'ma', state: 'MA', key: 'boston', displayName: 'Greater Boston', hubSlug: 'boston', hubHref: '/hubs/massachusetts/boston', kind: 'county' },
  { group: 'ma', state: 'MA', key: 'worcester', displayName: 'Worcester', hubSlug: 'worcester', hubHref: '/hubs/massachusetts/worcester', kind: 'county' },
  { group: 'ma', state: 'MA', key: 'springfield', displayName: 'Springfield', hubSlug: 'springfield', hubHref: '/hubs/massachusetts/springfield', kind: 'county' },
  { group: 'ms', state: 'MS', key: 'jackson', displayName: 'Jackson metro', hubSlug: 'jackson', hubHref: '/hubs/mississippi/jackson', kind: 'county' },
  { group: 'ms', state: 'MS', key: 'gulfport-biloxi', displayName: 'Gulfport–Biloxi', hubSlug: 'gulfport-biloxi', hubHref: '/hubs/mississippi/gulfport-biloxi', kind: 'county' },
  { group: 'ms', state: 'MS', key: 'hattiesburg', displayName: 'Hattiesburg', hubSlug: 'hattiesburg', hubHref: '/hubs/mississippi/hattiesburg', kind: 'county' },
  { group: 'ms', state: 'MS', key: 'southaven', displayName: 'Southaven / DeSoto', hubSlug: 'southaven', hubHref: '/hubs/mississippi/southaven', kind: 'county' },
  { group: 'ms', state: 'MS', key: 'tupelo', displayName: 'Tupelo', hubSlug: 'tupelo', hubHref: '/hubs/mississippi/tupelo', kind: 'county' },
  { group: 'ms', state: 'MS', key: 'meridian', displayName: 'Meridian', hubSlug: 'meridian', hubHref: '/hubs/mississippi/meridian', kind: 'county' },
];

export function marketIdsForNavHub(state: DirectoryNavState, hubSlug: string): string[] {
  const rows =
    state === 'TX'
      ? txMarkets(hubSlug)
      : state === 'OH'
        ? ohMarkets(hubSlug)
        : state === 'NC'
          ? ncMarkets(hubSlug)
          : state === 'NV'
            ? nvMarkets(hubSlug)
            : state === 'VT'
              ? vtMarkets(hubSlug)
              : state === 'MA'
                ? maMarkets(hubSlug)
                : state === 'MS'
                  ? msMarkets(hubSlug)
                  : state === 'NJ'
                    ? njRegions(hubSlug)
                    : [];
  return rows.map((row) => row.id);
}

function floridaCountyJob(id: string): CountJob {
  return {
    key: `FL:launch_county_id:${id}`,
    state: 'FL',
    field: 'launch_county_id',
    ids: [id],
  };
}

/** Count every launch county. Directory rows publish only destinations whose totals match. */
function floridaCountyJobSpecs(): RowSpec[] {
  return flLaunchCountyNavRows().map((row) => ({
    group: 'fl',
    key: row.id,
    displayName: row.displayName,
    hubSlug: row.hubSlug,
    hubHref: row.hubHref,
    kind: 'county',
    job: floridaCountyJob(row.id),
  }));
}

function floridaSpecs(): RowSpec[] {
  const countyPages = new Set<string>(FL_DIRECTORY_COUNTY_PAGE_IDS);
  const specs: RowSpec[] = floridaCountyJobSpecs().filter((row) => countyPages.has(row.key));
  specs.push({
    group: 'fl',
    key: 'tampa-metro',
    displayName: 'Tampa Bay metro',
    hubSlug: 'tampa',
    hubHref: '/hubs/florida/tampa',
    kind: 'aggregate',
    sumJobKeys: FL_TAMPA_METRO_COUNTY_IDS.map((id) => `FL:launch_county_id:${id}`),
  });
  specs.push({
    group: 'fl',
    key: 'orlando-metro',
    displayName: 'Orlando metro',
    hubSlug: 'orlando',
    hubHref: '/hubs/florida/orlando',
    kind: 'aggregate',
    sumJobKeys: FL_ORLANDO_METRO_COUNTY_IDS.map((id) => `FL:launch_county_id:${id}`),
  });
  const members = launchCountiesForHubSlug('miami-fort-lauderdale').map((county) => county.id);
  specs.push({
    group: 'fl',
    key: 'south-florida',
    displayName: 'South Florida (tri-county)',
    hubSlug: 'miami-fort-lauderdale',
    hubHref: '/hubs/south-florida',
    kind: 'aggregate',
    sumJobKeys: members.map((id) => `FL:launch_county_id:${id}`),
  });
  return specs;
}

function marketSpecs(): RowSpec[] {
  return MARKET_ROWS.map((row) => {
    const ids = marketIdsForNavHub(row.state, row.hubSlug);
    return {
      ...row,
      job: {
        key: `${row.state}:launch_market_id:${ids.join(',')}`,
        state: row.state,
        field: 'launch_market_id',
        ids,
      },
    };
  });
}

export function directoryLaunchNavSpecs(): RowSpec[] {
  return [...floridaSpecs(), ...marketSpecs()];
}

async function readCount(task: Promise<HeadCount>): Promise<HeadCount> {
  try {
    const count = await task;
    if (!isReadyCount(count)) return unavailableCount();
    return count;
  } catch {
    return unavailableCount();
  }
}

async function runBounded(tasks: Array<() => Promise<void>>, limit: number): Promise<void> {
  if (tasks.length === 0) return;
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    while (cursor < tasks.length) {
      const index = cursor;
      cursor += 1;
      await tasks[index]!();
    }
  });
  await Promise.all(workers);
}

async function productionClient(): Promise<NavCountClient> {
  const mod = await import('@/lib/dfs/provider-head-count');
  return {
    stateCount: (state) => mod.countVerifiedProvidersInState(state),
    structuredCount: (state, field, ids) => mod.exactStructuredProviderCount(state, field, ids),
  };
}

const NAV_STATES: readonly DirectoryNavState[] = ['FL', 'TX', 'OH', 'NC', 'NV', 'VT', 'MA', 'MS', 'NJ'];

function unavailableDirectoryLaunchNav(): DirectoryLaunchNav {
  const specs = directoryLaunchNavSpecs();
  const rows: DirectoryLaunchNav['rows'] = {
    fl: [],
    tx: [],
    oh: [],
    nj: [],
    nc: [],
    nv: [],
    vt: [],
    ma: [],
    ms: [],
  };
  for (const spec of specs) {
    rows[spec.group].push({
      key: spec.key,
      displayName: spec.displayName,
      hubSlug: spec.hubSlug,
      hubHref: spec.hubHref,
      kind: spec.kind,
      total: unavailableCount(),
    });
  }
  return {
    states: Object.fromEntries(NAV_STATES.map((state) => [state, unavailableCount()])) as Record<
      DirectoryNavState,
      HeadCount
    >,
    rows,
  };
}

async function settleWithin<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  if (ms <= 0) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function readCountUntil(task: Promise<HeadCount>, deadline: number): Promise<HeadCount> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) return unavailableCount();
  const settled = await settleWithin(readCount(task), remaining);
  return settled ?? unavailableCount();
}

async function loadDirectoryLaunchNavOnce(
  client: NavCountClient,
  deadline: number
): Promise<DirectoryLaunchNav> {
  const counts = client;
  const specs = directoryLaunchNavSpecs();
  const jobs = new Map<string, CountJob>();
  for (const spec of [...floridaCountyJobSpecs(), ...specs]) {
    if (spec.job && spec.job.ids.length > 0) jobs.set(spec.job.key, spec.job);
  }

  const stateResults = new Map<DirectoryNavState, HeadCount>();
  const byJob = new Map<string, HeadCount>();
  const tasks: Array<() => Promise<void>> = [
    ...NAV_STATES.map((state) => async () => {
      stateResults.set(state, await readCountUntil(counts.stateCount(state), deadline));
    }),
    ...[...jobs.values()].map((job) => async () => {
      byJob.set(
        job.key,
        await readCountUntil(counts.structuredCount(job.state, job.field, job.ids), deadline)
      );
    }),
  ];
  await runBounded(tasks, DIRECTORY_NAV_MAX_IN_FLIGHT);

  const rows: DirectoryLaunchNav['rows'] = {
    fl: [],
    tx: [],
    oh: [],
    nj: [],
    nc: [],
    nv: [],
    vt: [],
    ma: [],
    ms: [],
  };
  for (const spec of specs) {
    const total = spec.sumJobKeys
      ? combineHeadCounts(spec.sumJobKeys.map((key) => byJob.get(key) ?? unavailableCount()))
      : spec.job && spec.job.ids.length > 0
        ? (byJob.get(spec.job.key) ?? unavailableCount())
        : unavailableCount();
    rows[spec.group].push({
      key: spec.key,
      displayName: spec.displayName,
      hubSlug: spec.hubSlug,
      hubHref: spec.hubHref,
      kind: spec.kind,
      total,
    });
  }

  return {
    states: Object.fromEntries(
      NAV_STATES.map((state) => [state, stateResults.get(state) ?? unavailableCount()])
    ) as Record<DirectoryNavState, HeadCount>,
    rows,
  };
}

/**
 * Count-only navigation for the public directory.
 * Pass a client in tests. The default client is the existing head-count
 * readers. The directory page calls this only when the ZIP fast path is off.
 * The request waits for those counts, with a bounded timeout, before the nav
 * is rendered. A timeout or failure stays unavailable and is never stored as zero.
 */
export async function loadDirectoryLaunchNav(
  client?: NavCountClient,
  options?: { timeoutMs?: number }
): Promise<DirectoryLaunchNav> {
  const timeoutMs = options?.timeoutMs ?? DIRECTORY_NAV_READY_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  const loaded = await settleWithin(
    (async () => {
      const counts = client ?? (await productionClient());
      return loadDirectoryLaunchNavOnce(counts, deadline);
    })(),
    timeoutMs
  );
  return loaded ?? unavailableDirectoryLaunchNav();
}
