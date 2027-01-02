import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { isReadyCount, unavailableCount, type HeadCount } from '@/lib/dfs/provider-count';
import { flLaunchCountyNavRows, launchCountiesForHubSlug } from '@/lib/dfs/launch-counties';
import { getHubBySlug } from '@/lib/hubs/registry';
import { launchMarketsForHubSlug as ohMarkets } from '@/lib/odi/launch-markets';
import { launchRegionsForHubSlug as njRegions } from '@/lib/nj/launch-regions';
import {
  DIRECTORY_LAUNCH_NAV_WIRED,
  DIRECTORY_NAV_MAX_IN_FLIGHT,
  DIRECTORY_NAV_READY_TIMEOUT_MS,
  FL_ORLANDO_METRO_COUNTY_IDS,
  FL_TAMPA_METRO_COUNTY_IDS,
  directoryLaunchNavSpecs,
  loadDirectoryLaunchNav,
  marketIdsForNavHub,
  type NavCountClient,
} from './launch-nav-counts';

const root = join(import.meta.dirname, '../..');

function ready(value: number, asOf = 1_700_000_000_000): HeadCount {
  return { value, asOf, stale: false };
}

test('count-only navigation is wired and the ZIP fast path is unchanged', () => {
  assert.equal(DIRECTORY_LAUNCH_NAV_WIRED, true);
  assert.equal(DIRECTORY_NAV_MAX_IN_FLIGHT, 4);
  const page = readFileSync(join(root, 'app/directory/page.tsx'), 'utf8');
  const loader = readFileSync(join(root, 'lib/directory/launch-nav-counts.ts'), 'utf8');
  assert.match(page, /loadDirectoryLaunchNav/);
  assert.equal(page.includes('getLaunchCountyLiveTotals'), false);
  assert.equal(page.includes('getTxLaunchMarketLiveTotals'), false);
  assert.equal(page.includes('getCachedVerifiedLaunchCounts'), false);
  assert.equal(page.includes('countVerifiedNewJerseyProviders'), false);
  assert.equal(page.includes('readCachedStateDirectory'), false);
  assert.equal(page.includes('STATE_DIRECTORY_CACHE_RELEASED'), false);
  assert.equal(page.includes('state-browse-cache'), false);
  assert.equal(page.includes('providers-by-county'), false);
  assert.match(page, /skipLaunchFanout = Boolean\(zipGeo \|\| zipParam\)/);
  assert.match(page, /skipLaunchFanout \? null : await loadDirectoryLaunchNav\(\)/);
  assert.match(page, /pageSize = zipGeo \? 48 : DIRECTORY_PAGE_SIZE/);
  assert.match(page, /offset: \(requestedPage - 1\) \* pageSize/);
  assert.match(page, /offset: \(page - 1\) \* pageSize/);
  assert.ok(page.indexOf('ZIP location needs clarification') < page.indexOf('await loadDirectoryLaunchNav()'));
  assert.match(page, /verifiedOnly: true/);
  assert.match(page, /DirectoryPagination/);
  assert.match(page, /shouldShowDirectoryCountEntry\(njCount\)/);
  assert.match(page, /shouldShowDirectoryCountEntry\(ncCount\)/);
  assert.equal(page.includes('? njCount.value : 0'), false);
  assert.equal(page.includes('? ncCount.value : 0'), false);
  assert.match(page, /state=FL&verified=true/);
  assert.match(page, /state=TX&verified=true/);
  assert.match(page, /state=OH&verified=true/);
  assert.match(page, /state=NC&verified=true/);
  assert.match(page, /getDirectoryStateIntro/);
  assert.match(page, /regulatorHasLoaSpecialtyTags/);
  assert.match(page, /This is not a finding of zero listings/);
  assert.equal(loader.includes('getHubInventory'), false);
  assert.equal(loader.includes("from('providers')"), false);
  assert.equal(loader.includes('select('), false);
  assert.match(loader, /DIRECTORY_NAV_MAX_IN_FLIGHT/);
  assert.match(loader, /DIRECTORY_NAV_READY_TIMEOUT_MS/);
  assert.equal(loader.includes('unstable_cache'), false);
  assert.equal(loader.includes('revalidate'), false);
});

test('every published nav hub resolves at least one count id', () => {
  const pageSource = readFileSync(join(root, 'lib/dfs/providers-by-county.ts'), 'utf8');
  const nav = loadCatalogFromSource(pageSource);
  assert.ok(nav.length > 30);
  for (const row of nav) {
    assert.ok(marketIdsForNavHub(row.state, row.hubSlug).length > 0, `${row.state}:${row.hubSlug}`);
  }

  const specs = directoryLaunchNavSpecs();
  const counties = flLaunchCountyNavRows();
  assert.ok(counties.length > 0);
  for (const county of counties) {
    if (!['miami_dade', 'broward', 'palm_beach', 'duval'].includes(county.id)) {
      assert.equal(
        specs.some((row) => row.group === 'fl' && row.key === county.id),
        false,
        county.id
      );
      continue;
    }
    const spec = specs.find((row) => row.group === 'fl' && row.key === county.id);
    assert.ok(spec, county.id);
    assert.equal(spec.kind, 'county');
    const job = spec.job;
    assert.ok(job);
    assert.equal(job.state, 'FL');
    assert.equal(job.field, 'launch_county_id');
    assert.deepEqual([...job.ids], [county.id]);
  }

  const members = launchCountiesForHubSlug('miami-fort-lauderdale').map((county) => county.id);
  const south = specs.find((row) => row.group === 'fl' && row.key === 'south-florida');
  assert.ok(south);
  assert.equal(south.kind, 'aggregate');
  assert.equal(south.hubHref, '/hubs/south-florida');
  assert.equal(south.job, undefined);
  assert.deepEqual(
    [...(south.sumJobKeys ?? [])].sort(),
    members.map((id) => `FL:launch_county_id:${id}`).sort()
  );
  for (const id of members) {
    const uses = specs.filter(
      (row) => row.job?.state === 'FL' && row.job.field === 'launch_county_id' && row.job.ids.includes(id)
    );
    assert.equal(uses.length, 1, id);
  }
});

test('count-only nav matches the current hub list and does not invent zeros', async () => {
  const calls: Array<{ state: string; field: string; ids: readonly string[] }> = [];
  let inflight = 0;
  let maxInflight = 0;
  const client: NavCountClient = {
    stateCount: async (state) => {
      inflight += 1;
      maxInflight = Math.max(maxInflight, inflight);
      await delay(5);
      inflight -= 1;
      if (state === 'TX') throw new Error('provider count unavailable');
      return ready(state.length);
    },
    structuredCount: async (state, field, ids) => {
      calls.push({ state, field, ids: [...ids] });
      inflight += 1;
      maxInflight = Math.max(maxInflight, inflight);
      await delay(5);
      inflight -= 1;
      if (state === 'FL' && ids.length === 1 && ids[0] === 'miami_dade') {
        throw new Error('provider count unavailable');
      }
      if (state === 'FL' && ids.length === 1) return ready(ids[0]!.length * 10);
      return ready(100 + ids.length);
    },
  };

  const nav = await loadDirectoryLaunchNav(client);
  assert.deepEqual(
    nav.rows.fl.map((row) => [row.key, row.hubSlug, row.hubHref, row.kind]),
    [
      ['miami_dade', 'miami-dade', '/hubs/florida/miami-dade', 'county'],
      ['broward', 'broward-county', '/hubs/florida/broward-county', 'county'],
      ['palm_beach', 'palm-beach-county', '/hubs/florida/palm-beach-county', 'county'],
      ['duval', 'jacksonville', '/hubs/florida/jacksonville', 'county'],
      ['tampa-metro', 'tampa', '/hubs/florida/tampa', 'aggregate'],
      ['orlando-metro', 'orlando', '/hubs/florida/orlando', 'aggregate'],
      ['south-florida', 'miami-fort-lauderdale', '/hubs/south-florida', 'aggregate'],
    ]
  );
  const south = nav.rows.fl[nav.rows.fl.length - 1]!;
  assert.equal(south.key, 'south-florida');
  assert.equal(south.hubHref, '/hubs/south-florida');
  assert.equal(south.kind, 'aggregate');
  assert.equal(isReadyCount(south.total), false);

  const miami = nav.rows.fl.find((row) => row.key === 'miami_dade')!;
  assert.equal(isReadyCount(miami.total), false);
  const broward = nav.rows.fl.find((row) => row.key === 'broward')!;
  assert.deepEqual(broward.total, ready('broward'.length * 10));

  assert.equal(isReadyCount(nav.states.TX), false);
  assert.deepEqual(nav.states.FL, ready(2));
  assert.equal('value' in nav.states.TX, false);

  const dallas = calls.find((call) => call.ids.includes('dallas'));
  assert.ok(dallas);
  assert.equal(dallas.field, 'launch_market_id');
  assert.deepEqual([...dallas.ids].sort(), ['dallas', 'fort_worth']);
  assert.equal(calls.filter((call) => call.state === 'FL' && call.ids.length !== 1).length, 0);
  assert.equal(calls.filter((call) => call.field === 'launch_county_id' && call.state !== 'FL').length, 0);
  assert.ok(maxInflight > 1);
  assert.ok(maxInflight <= DIRECTORY_NAV_MAX_IN_FLIGHT);

  const pageSource = readFileSync(join(root, 'lib/dfs/providers-by-county.ts'), 'utf8');
  for (const expected of loadCatalogFromSource(pageSource)) {
    const found = nav.rows[expected.group].find((row) => row.hubSlug === expected.hubSlug && row.key === expected.key);
    assert.ok(found, `${expected.group}:${expected.key}`);
    assert.equal(found.displayName, expected.displayName);
    assert.equal(found.hubHref, expected.hubHref);
    assert.equal(found.kind, expected.kind);
  }
});

test('south florida sums its county counts', async () => {
  const client: NavCountClient = {
    stateCount: async () => ready(1),
    structuredCount: async (state, _field, ids) => {
      const asOf = Date.now();
      if (state !== 'FL' || ids.length !== 1) return ready(7, asOf);
      if (ids[0] === 'miami_dade') return ready(10, asOf);
      if (ids[0] === 'broward') return ready(20, asOf);
      if (ids[0] === 'palm_beach') return ready(30, asOf);
      return ready(1, asOf);
    },
  };
  const nav = await loadDirectoryLaunchNav(client);
  const south = nav.rows.fl.find((row) => row.key === 'south-florida');
  assert.ok(south && isReadyCount(south.total));
  assert.equal(south.total.value, 60);
});

test('a failed structured count is unavailable rather than zero', async () => {
  const client: NavCountClient = {
    stateCount: async () => unavailableCount(),
    structuredCount: async () => {
      throw new Error('57014');
    },
  };
  const nav = await loadDirectoryLaunchNav(client);
  for (const row of nav.rows.oh) {
    assert.equal(isReadyCount(row.total), false);
    assert.equal('value' in row.total, false);
  }
  assert.equal(isReadyCount(nav.states.FL), false);
  assert.equal('value' in nav.states.FL, false);
});

test('representative hubs match existing ids and do not double-count', async () => {
  const calls: Array<{ state: string; field: string; ids: readonly string[] }> = [];
  const asOf = Date.now();
  const client: NavCountClient = {
    stateCount: async () => ready(9, asOf),
    structuredCount: async (state, field, ids) => {
      calls.push({ state, field, ids: [...ids] });
      return ready(ids.length, asOf);
    },
  };
  const nav = await loadDirectoryLaunchNav(client);
  const counties = flLaunchCountyNavRows();
  const flCalls = calls.filter((call) => call.state === 'FL');
  assert.equal(flCalls.length, counties.length);
  for (const id of ['miami_dade', 'duval', 'broward', 'palm_beach'] as const) {
    const matches = flCalls.filter((call) => call.ids.length === 1 && call.ids[0] === id);
    assert.equal(matches.length, 1, id);
    assert.equal(matches[0]!.field, 'launch_county_id');
  }
  const members = launchCountiesForHubSlug('miami-fort-lauderdale').map((county) => county.id);
  assert.deepEqual([...members].sort(), ['broward', 'miami_dade', 'palm_beach']);
  assert.equal(
    flCalls.filter((call) => call.ids.length !== 1).length,
    0
  );
  const south = nav.rows.fl.find((row) => row.key === 'south-florida')!;
  assert.equal(south.hubHref, '/hubs/south-florida');
  assert.equal(isReadyCount(south.total) && south.total.value, members.length);

  const dallasCalls = calls.filter(
    (call) => call.ids.includes('dallas') || call.ids.includes('fort_worth')
  );
  assert.equal(dallasCalls.length, 1);
  assert.equal(dallasCalls[0]!.state, 'TX');
  assert.equal(dallasCalls[0]!.field, 'launch_market_id');
  assert.deepEqual([...dallasCalls[0]!.ids].sort(), ['dallas', 'fort_worth']);
  const dallas = nav.rows.tx.find((row) => row.key === 'dallas-fort-worth')!;
  assert.equal(dallas.hubHref, '/hubs/texas/dallas-fort-worth');
  assert.equal(isReadyCount(dallas.total) && dallas.total.value, 2);

  const columbusIds = ohMarkets('columbus').map((market) => market.id);
  const columbusCall = calls.find((call) => call.state === 'OH' && call.ids.includes('columbus'));
  assert.ok(columbusCall);
  assert.equal(columbusCall.field, 'launch_market_id');
  assert.deepEqual([...columbusCall.ids].sort(), [...columbusIds].sort());
  assert.deepEqual(marketIdsForNavHub('OH', 'columbus'), columbusIds);

  const jerseyIds = njRegions('north-new-jersey').map((region) => region.id);
  const jerseyCall = calls.find((call) => call.state === 'NJ' && call.ids.includes('north_jersey'));
  assert.ok(jerseyCall);
  assert.equal(jerseyCall.field, 'launch_market_id');
  assert.deepEqual([...jerseyCall.ids].sort(), [...jerseyIds].sort());
  assert.ok(jerseyIds.length > 0);

  const seen = new Set<string>();
  for (const call of calls) {
    const uniqueIds = new Set(call.ids);
    assert.equal(uniqueIds.size, call.ids.length, `${call.state}:${call.field}`);
    for (const id of call.ids) {
      const token = `${call.state}:${call.field}:${id}`;
      assert.equal(seen.has(token), false, token);
      seen.add(token);
    }
  }
});

test('stale ready counts pass through and failures stay unavailable', async () => {
  const stale: HeadCount = { value: 12, asOf: Date.now() - 2 * 60 * 60 * 1000, stale: true };
  const client: NavCountClient = {
    stateCount: async (state) => (state === 'OH' ? stale : ready(4, Date.now())),
    structuredCount: async (state, _field, ids) => {
      if (state === 'OH' && ids.includes('columbus')) return stale;
      if (state === 'FL' && ids.length === 1 && ids[0] === 'duval') throw new Error('provider count unavailable');
      return ready(3, Date.now());
    },
  };
  const nav = await loadDirectoryLaunchNav(client);
  assert.deepEqual(nav.states.OH, stale);
  const columbus = nav.rows.oh.find((row) => row.key === 'columbus')!;
  assert.deepEqual(columbus.total, stale);
  assert.equal(columbus.hubHref, '/hubs/ohio/columbus');
  const duval = nav.rows.fl.find((row) => row.key === 'duval')!;
  assert.equal(isReadyCount(duval.total), false);
  assert.equal('value' in duval.total, false);
  assert.equal(duval.hubHref.includes('jacksonville'), true);
});

test('Tampa and Orlando directory rows use metro pages and metro totals', async () => {
  for (const slug of [
    'hillsborough',
    'pinellas',
    'pasco',
    'orange',
    'osceola',
    'seminole',
    'hillsborough-county',
    'pinellas-county',
    'pasco-county',
    'orange-county',
    'osceola-county',
    'seminole-county',
  ]) {
    assert.equal(getHubBySlug('florida', slug), undefined, slug);
  }
  assert.ok(getHubBySlug('florida', 'tampa'));
  assert.ok(getHubBySlug('florida', 'orlando'));

  const asOf = Date.now();
  const countyValues: Record<string, number> = {
    hillsborough: 10,
    pinellas: 20,
    pasco: 30,
    orange: 4,
    osceola: 5,
    seminole: 6,
  };
  const client: NavCountClient = {
    stateCount: async () => ready(1, asOf),
    structuredCount: async (state, _field, ids) => {
      if (state === 'FL' && ids.length === 1 && countyValues[ids[0]!]) {
        return ready(countyValues[ids[0]!]!, asOf);
      }
      return ready(1, asOf);
    },
  };
  const nav = await loadDirectoryLaunchNav(client);
  assert.equal(
    nav.rows.fl.some((row) =>
      ['hillsborough', 'pinellas', 'pasco', 'orange', 'osceola', 'seminole'].includes(row.key)
    ),
    false
  );
  const tampa = nav.rows.fl.find((row) => row.key === 'tampa-metro');
  const orlando = nav.rows.fl.find((row) => row.key === 'orlando-metro');
  assert.ok(tampa);
  assert.ok(orlando);
  assert.equal(tampa.displayName, 'Tampa Bay metro');
  assert.equal(tampa.hubHref, '/hubs/florida/tampa');
  assert.equal(tampa.kind, 'aggregate');
  assert.equal(isReadyCount(tampa.total) && tampa.total.value, 60);
  assert.equal(orlando.displayName, 'Orlando metro');
  assert.equal(orlando.hubHref, '/hubs/florida/orlando');
  assert.equal(orlando.kind, 'aggregate');
  assert.equal(isReadyCount(orlando.total) && orlando.total.value, 15);
  assert.deepEqual([...FL_TAMPA_METRO_COUNTY_IDS], ['hillsborough', 'pinellas', 'pasco']);
  assert.deepEqual([...FL_ORLANDO_METRO_COUNTY_IDS], ['orange', 'osceola', 'seminole']);
});

test('directory nav waits for slow counts and falls back to unavailable on timeout', async () => {
  assert.equal(DIRECTORY_NAV_READY_TIMEOUT_MS > 0, true);
  const asOf = Date.now();
  const slow: NavCountClient = {
    stateCount: async () => {
      await delay(40);
      return ready(8, asOf);
    },
    structuredCount: async () => {
      await delay(40);
      return ready(3, asOf);
    },
  };
  const readyNav = await loadDirectoryLaunchNav(slow, { timeoutMs: 3_000 });
  assert.equal(isReadyCount(readyNav.states.FL) && readyNav.states.FL.value, 8);
  const miami = readyNav.rows.fl.find((row) => row.key === 'miami_dade');
  assert.ok(miami && isReadyCount(miami.total));
  assert.equal(miami.total.value, 3);

  const hung: NavCountClient = {
    stateCount: () => new Promise(() => {}),
    structuredCount: () => new Promise(() => {}),
  };
  const timedOut = await loadDirectoryLaunchNav(hung, { timeoutMs: 40 });
  assert.equal(isReadyCount(timedOut.states.NC), false);
  assert.equal('value' in timedOut.states.NC, false);
  for (const row of timedOut.rows.fl) {
    assert.equal(isReadyCount(row.total), false);
    assert.equal('value' in row.total, false);
  }
});

test('concurrent count reads stay at or under four', async () => {
  let inflight = 0;
  let maxInflight = 0;
  let started = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const client: NavCountClient = {
    stateCount: async () => {
      started += 1;
      inflight += 1;
      maxInflight = Math.max(maxInflight, inflight);
      await gate;
      inflight -= 1;
      return ready(1, Date.now());
    },
    structuredCount: async () => {
      started += 1;
      inflight += 1;
      maxInflight = Math.max(maxInflight, inflight);
      await gate;
      inflight -= 1;
      return ready(1, Date.now());
    },
  };
  const pending = loadDirectoryLaunchNav(client);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(inflight, DIRECTORY_NAV_MAX_IN_FLIGHT);
  assert.equal(maxInflight, DIRECTORY_NAV_MAX_IN_FLIGHT);
  release();
  await pending;
  assert.ok(started > DIRECTORY_NAV_MAX_IN_FLIGHT);
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadCatalogFromSource(source: string): Array<{
  group: 'tx' | 'oh' | 'nj' | 'nc' | 'nv' | 'vt' | 'ma' | 'ms';
  state: 'TX' | 'OH' | 'NJ' | 'NC' | 'NV' | 'VT' | 'MA' | 'MS';
  key: string;
  displayName: string;
  hubSlug: string;
  hubHref: string;
  kind: 'county' | 'aggregate';
}> {
  const groups = [
    ['getTxLaunchMarketLiveTotals', 'tx', 'TX'],
    ['getOhLaunchMarketLiveTotals', 'oh', 'OH'],
    ['getNjLaunchRegionLiveTotals', 'nj', 'NJ'],
    ['getNcLaunchMarketLiveTotals', 'nc', 'NC'],
    ['getNvLaunchMarketLiveTotals', 'nv', 'NV'],
    ['getVtLaunchMarketLiveTotals', 'vt', 'VT'],
    ['getMaLaunchMarketLiveTotals', 'ma', 'MA'],
    ['getMsLaunchMarketLiveTotals', 'ms', 'MS'],
  ] as const;
  const out: Array<{
    group: 'tx' | 'oh' | 'nj' | 'nc' | 'nv' | 'vt' | 'ma' | 'ms';
    state: 'TX' | 'OH' | 'NJ' | 'NC' | 'NV' | 'VT' | 'MA' | 'MS';
    key: string;
    displayName: string;
    hubSlug: string;
    hubHref: string;
    kind: 'county' | 'aggregate';
  }> = [];
  for (const [fn, group, state] of groups) {
    const start = source.indexOf(`export async function ${fn}`);
    const end = source.indexOf('export async function', start + 10);
    const body = source.slice(start, end === -1 ? undefined : end);
    const pattern =
      /key: '([^']+)',\s*displayName: '([^']+)',\s*hubSlug: '([^']+)',\s*hubHref: '([^']+)',\s*kind: '([^']+)'/g;
    for (const match of body.matchAll(pattern)) {
      out.push({
        group,
        state,
        key: match[1]!,
        displayName: match[2]!,
        hubSlug: match[3]!,
        hubHref: match[4]!,
        kind: match[5] as 'county' | 'aggregate',
      });
    }
  }
  return out;
}
