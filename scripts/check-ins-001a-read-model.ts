/**
 * INS-THUNDERSTORM-001A read model. No database: supabase-js runs against an
 * in-process fetch stub, and the SQL drafts are compared as text.
 *   npm run check:ins-001a-read-model
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://stub.test';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'stub-anon-key';
Object.assign(globalThis, { AsyncLocalStorage });
(globalThis as Record<string, unknown>).__incrementalCache = {
  generateCacheKey: async (key: string) => key,
  get: async () => null,
  set: async () => undefined,
};

type Reply = { status: number; body: unknown; headers?: Record<string, string> };
type Call = { method: string; path: string; params: URLSearchParams };
let calls: Call[] = [];
let respond: (call: Call) => Reply = () => ({ status: 200, body: [] });
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  assert.equal(url.host, 'stub.test', 'this check must never reach a real host');
  const call = { method: init?.method ?? 'GET', path: url.pathname.replace('/rest/v1/', ''), params: url.searchParams };
  calls.push(call);
  const reply = respond(call);
  return new Response(call.method === 'HEAD' ? null : JSON.stringify(reply.body), {
    status: reply.status,
    headers: { 'content-type': 'application/json', ...reply.headers },
  });
}) as typeof fetch;

const TABLE = 'provider_discovery_class';
const probeRow = [{ provider_id: '11111111-1111-4111-8111-111111111111' }];
const missing: Reply = {
  status: 404,
  body: { code: 'PGRST205', message: 'Could not find the table' },
  headers: { 'proxy-status': 'PostgREST; error=PGRST205' },
};
const missingEmbed: Reply = {
  status: 400,
  body: { code: 'PGRST200', message: 'Could not find a relationship' },
  headers: { 'proxy-status': 'PostgREST; error=PGRST200' },
};
const usesClass = (call: Call) =>
  call.path === TABLE || (call.params.get('select') ?? '').includes(TABLE);
const pages = () => calls.filter((call) => call.path === 'providers');

async function main() {
  const { DISCOVERY_CLASS_MAP } = await import('../lib/national/classification/discovery-class-map');
  const policy = await import('../lib/national/classification/discovery-policy');
  const source = await import('../lib/directory/discovery-class-source');
  const { getProviders, getProviderBySlug } = await import('../lib/providers/queries');
  const counts = await import('../lib/dfs/provider-head-count');
  const { clearRememberedCounts } = await import('../lib/dfs/provider-count-flight');

  const failures: string[] = [];
  let passed = 0;
  async function check(name: string, run: () => void | Promise<void>) {
    calls = [];
    respond = () => ({ status: 200, body: [] });
    source.resetDiscoverySourceMode();
    clearRememberedCounts();
    try {
      await run();
      passed += 1;
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n');
  const between = (text: string, start: string, end: string) => {
    const from = text.indexOf(start);
    const to = text.indexOf(end, from + start.length);
    assert.ok(from >= 0 && to > from, `missing ${start}`);
    return text.slice(from + start.length, to);
  };
  const forward = read('supabase/drafts/ins-001a-discovery-class-forward-NOT-APPLIED.sql');
  const preflight = read('supabase/drafts/ins-001a-discovery-class-preflight-NOT-APPLIED.sql');
  const rollback = read('supabase/drafts/ROLLBACK-ins-001a-discovery-class-NOT-APPLIED.sql');
  const sqlRows = (text: string) =>
    [...text.matchAll(/\('([^']*)', '([^']*)', '([^']*)', '([^']*)'\)/g)].map((m) => m.slice(1, 5).join('|'));

  await check('SQL maps equal the TypeScript map', () => {
    const expected = DISCOVERY_CLASS_MAP.map((row) => row.join('|'));
    assert.equal(new Set(expected).size, expected.length);
    assert.deepEqual(sqlRows(between(forward, '-- MAP ROWS BEGIN', '-- MAP ROWS END')), expected);
    assert.deepEqual(
      sqlRows(between(preflight, 'WITH license_class_map (state, kind, token, role) AS (VALUES', '\n),')),
      expected
    );
    for (const [, , token] of DISCOVERY_CLASS_MAP) assert.equal(policy.normalizeClassToken(token), token);
  });

  await check('preflight classifies with the same text as the view', () => {
    const view = between(forward, 'WITH source_rows AS (', 'SELECT p.id AS provider_id,')
      .replaceAll('discovery_private.', '');
    const inline = between(preflight, '-- CLASS SOURCE BEGIN\nsource_rows AS (', ',\nclass_source AS MATERIALIZED (');
    assert.equal(inline.trim(), view.trim());
  });

  await check('SQL safety shape', () => {
    for (const text of [forward, preflight, rollback]) assert.match(text, /^-- NOT APPLIED\n/);
    const code = (text: string) => text.replace(/--.*$/gm, '');
    assert.doesNotMatch(code(forward), /ALTER TABLE public\.providers|UPDATE public\.|DELETE FROM public\.(?!provider_discovery_class)/);
    assert.match(preflight, /BEGIN TRANSACTION READ ONLY;/);
    assert.match(preflight, /ROLLBACK;\s*$/);
    assert.doesNotMatch(code(preflight), /\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|GRANT|TRUNCATE)\b/);
    assert.doesNotMatch(code(rollback), /CASCADE/);
    for (const line of code(rollback).split('\n').filter((l) => l.startsWith('DROP'))) {
      assert.match(line, /discovery_private|provider_discovery_class/);
    }
    assert.doesNotMatch(forward, /dfs_license_raw(?! id)/);
  });

  await check('state list: class and state filter on the page that is counted', async () => {
    respond = (call) => ({ status: 200, body: call.path === TABLE ? probeRow : [] });
    await getProviders({ state: 'FL' });
    const [page] = pages();
    assert.match(page!.params.get('select')!, /provider_discovery_class!inner\(class,\s*state\)/);
    assert.equal(page!.params.get(`${TABLE}.class`), 'in.(agency,neutral)');
    assert.equal(page!.params.get(`${TABLE}.state`), 'eq.FL');
    assert.equal(page!.params.has('states_licensed'), false);
    assert.equal(page!.params.has('or'), false);
  });

  await check('no place lists agencies only; ZIP has no state filter', async () => {
    respond = (call) => ({ status: 200, body: call.path === TABLE ? probeRow : [] });
    await getProviders({});
    await getProviders({ zip: '33101' });
    assert.equal(pages()[0]!.params.get(`${TABLE}.class`), 'in.(agency)');
    assert.equal(pages()[1]!.params.get(`${TABLE}.class`), 'in.(agency,neutral)');
    assert.equal(pages()[1]!.params.has(`${TABLE}.state`), false);
    assert.equal(calls.filter((call) => call.path === TABLE).length, 1, 'the probe is remembered');
  });

  await check('exact license skips the class filter; empty name search retries the exact name', async () => {
    respond = (call) => ({ status: 200, body: call.path === TABLE ? probeRow : [] });
    await getProviders({ query: 'L125571' });
    assert.equal(pages()[0]!.params.get('or')!.includes('L125571'), true);
    assert.equal(usesClass(pages()[0]!), false);
    calls = [];
    await getProviders({ query: 'Held_Record Holdings' });
    assert.equal(pages().length, 2);
    assert.equal(pages()[0]!.params.get(`${TABLE}.class`), 'in.(agency,neutral,title)');
    assert.equal(usesClass(pages()[1]!), false);
    assert.equal(pages()[1]!.params.get('name'), 'ilike.Held\\_Record Holdings');
  });

  await check('a license number is not read as a ZIP', async () => {
    const { looksLikeZip } = await import('../lib/tools/zip-resolve');
    for (const zip of ['33101', ' 33101 ', '33101-1234', 'Miami 33101', 'Miami, FL 33101']) {
      assert.equal(looksLikeZip(zip), true, zip);
    }
    for (const other of ['L125571', 'L 125571', '6020106', 'W000999', 'Agency 1234567', '', null]) {
      assert.equal(looksLikeZip(other), false, String(other));
    }
  });

  await check('SQL not applied, or an empty table: the earlier predicate', async () => {
    for (const probe of [missing, { status: 200, body: [] } as Reply]) {
      source.resetDiscoverySourceMode();
      calls = [];
      respond = (call) => (call.path === TABLE ? probe : { status: 200, body: [] });
      await getProviders({ state: 'FL' });
      assert.equal(pages().length, 1);
      assert.equal(usesClass(pages()[0]!), false);
      assert.equal(pages()[0]!.params.get('states_licensed'), 'cs.{FL}');
      assert.match(pages()[0]!.params.get('or')!, /license_info\.is\.null/);
    }
  });

  await check('rolled back while class mode is remembered: same request falls back', async () => {
    let dropped = false;
    respond = (call) => {
      if (dropped && usesClass(call)) return call.path === TABLE ? missing : missingEmbed;
      return { status: 200, body: call.path === TABLE ? probeRow : [] };
    };
    await getProviders({ state: 'FL' });
    dropped = true;
    calls = [];
    await getProviders({ state: 'FL' });
    assert.deepEqual(pages().map(usesClass), [true, false]);
  });

  await check('counts use the class source and fall back on a missing relation', async () => {
    let dropped = false;
    respond = (call) => {
      if (dropped && usesClass(call)) return call.path === TABLE ? missing : missingEmbed;
      if (call.method === 'HEAD') {
        return { status: 200, body: null, headers: { 'content-range': usesClass(call) ? '*/10' : '*/25' } };
      }
      return { status: 200, body: call.path === TABLE ? probeRow : [] };
    };
    const value = (count: unknown) => (count as { value?: number }).value;
    assert.equal(value(await counts.exactVerifiedStateCount('FL')), 10);
    const state = calls.find((call) => call.method === 'HEAD')!;
    assert.equal(state.path, TABLE);
    assert.equal(state.params.get('state'), 'eq.FL');
    assert.equal(state.params.get('class'), 'in.(agency,neutral)');
    assert.equal(value(await counts.exactStructuredProviderCount('FL', 'launch_county_id', ['broward'])), 10);
    assert.equal(await counts.countDiscoveryAgencies('FL'), 10);
    dropped = true;
    clearRememberedCounts();
    assert.equal(value(await counts.exactVerifiedStateCount('FL')), 25);
    assert.equal(value(await counts.exactStructuredProviderCount('FL', 'launch_county_id', ['broward'])), 25);
    assert.equal(await counts.countDiscoveryAgencies('FL'), null);
  });

  await check('a slow or failed probe is not read as a missing table', async () => {
    const timeout: Reply = { status: 500, body: { code: '57014', message: 'statement timeout' } };
    assert.equal(source.isMissingDiscoveryClass({ code: '57014' }), false);
    assert.equal(source.isMissingDiscoveryClass({ code: '42501' }), false);
    respond = (call) => (call.path === TABLE ? timeout : { status: 200, body: [] });
    await getProviders({ state: 'FL' });
    assert.equal(usesClass(pages()[0]!), false);
  });

  await check('profile robots, schema, and sitemap follow the stored class', () => {
    const base = {
      state: 'FL',
      licenses: [{ state: 'FL', type: 'Health', license_number: 'L1' }],
    };
    const of = (discovery_class?: Parameters<typeof policy.decideProfileDiscovery>[0]['discovery_class']) =>
      policy.decideProfileDiscovery({ ...base, discovery_class });
    const shape = (d: ReturnType<typeof of>) => [d.indexable, d.sitemapEligible, d.schemaType];
    assert.deepEqual(shape(of('agency')), [true, true, 'InsuranceAgency']);
    assert.deepEqual(shape(of('title')), [true, false, null]);
    assert.deepEqual(shape(of('neutral')), [true, false, null]);
    assert.deepEqual(shape(of('excluded')), [false, false, null]);
    assert.deepEqual(shape(of('held')), [false, false, null]);
    assert.deepEqual(shape(of(null)), [false, false, null]);
    // Source not read: what the live site does today.
    assert.deepEqual(shape(of(undefined)), [true, false, 'InsuranceAgency']);
  });

  await check('embedded class is read from the row', () => {
    assert.equal(source.embeddedDiscoveryClass({}), undefined);
    assert.equal(source.embeddedDiscoveryClass({ [TABLE]: null }), null);
    assert.equal(source.embeddedDiscoveryClass({ [TABLE]: { class: 'title', state: 'FL' } }), 'title');
    assert.equal(source.embeddedDiscoveryClass({ [TABLE]: { class: 'new', state: 'FL' } }), 'held');
  });

  await check('profile read embeds the class without requiring a row', async () => {
    respond = (call) => ({ status: 200, body: call.path === TABLE ? probeRow : [] });
    await getProviderBySlug('some-agency');
    assert.match(pages()[0]!.params.get('select')!, /provider_discovery_class\(class,\s*state\)/);
  });

  await check('hubs have no direct state predicate left and the sitemap adds no providers', () => {
    const hub = read('lib/dfs/providers-by-county.ts');
    assert.equal(hub.split(".contains('states_licensed'").length - 1, 1);
    assert.equal(hub.split('listedInState(supabase, mode,').length - 1, 10);
    assert.match(read('app/sitemap.ts'), /const providers: MetadataRoute\.Sitemap = \[\]/);
  });

  if (failures.length) {
    console.error('INS-001A read model checks FAILED:');
    for (const failure of failures) console.error(' ', failure);
    process.exit(1);
  }
  console.log(`INS-001A read model checks passed (${passed})`);
}

void main();
