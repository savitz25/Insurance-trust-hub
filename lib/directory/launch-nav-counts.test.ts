import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { isReadyCount, unavailableCount, type HeadCount } from '@/lib/dfs/provider-count';
import { flLaunchCountyNavRows } from '@/lib/dfs/launch-counties';
import {
  DIRECTORY_LAUNCH_NAV_WIRED,
  loadDirectoryLaunchNav,
  marketIdsForNavHub,
  type NavCountClient,
} from './launch-nav-counts';

const root = join(import.meta.dirname, '../..');

function ready(value: number, asOf = 1_700_000_000_000): HeadCount {
  return { value, asOf, stale: false };
}

test('navigation loader is not wired into the directory page', () => {
  assert.equal(DIRECTORY_LAUNCH_NAV_WIRED, false);
  const page = readFileSync(join(root, 'app/directory/page.tsx'), 'utf8');
  const loader = readFileSync(join(root, 'lib/directory/launch-nav-counts.ts'), 'utf8');
  assert.match(page, /getLaunchCountyLiveTotals/);
  assert.equal(page.includes('loadDirectoryLaunchNav'), false);
  assert.equal(page.includes('readCachedStateDirectory'), false);
  assert.equal(loader.includes('getHubInventory'), false);
  assert.equal(loader.includes("from('providers')"), false);
  assert.equal(loader.includes('select('), false);
});

test('every published nav hub resolves at least one count id', () => {
  const pageSource = readFileSync(join(root, 'lib/dfs/providers-by-county.ts'), 'utf8');
  const nav = loadCatalogFromSource(pageSource);
  assert.ok(nav.length > 30);
  for (const row of nav) {
    if (row.state === 'FL') continue;
    assert.ok(marketIdsForNavHub(row.state, row.hubSlug).length > 0, row.hubSlug);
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
  const counties = flLaunchCountyNavRows();
  assert.deepEqual(
    nav.rows.fl.slice(0, counties.length).map((row) => [row.key, row.hubSlug, row.hubHref, row.kind]),
    counties.map((row) => [row.id, row.hubSlug, row.hubHref, 'county'])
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
