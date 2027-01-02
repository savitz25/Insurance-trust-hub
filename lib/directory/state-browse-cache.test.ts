import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { CLASSIFICATION_REGISTRY_VERSION } from '@/lib/national/classification/types';
import { applyDirectoryZipScope } from '@/lib/providers/directory-scope';
import {
  STATE_DIRECTORY_CACHE_RELEASED,
  clearStateDirectoryCache,
  readCachedStateDirectory,
  stateDirectoryCacheKey,
  stateDirectoryCacheSize,
  stateDirectoryEligibilityPolicy,
} from './state-browse-cache';

const root = join(import.meta.dirname, '../..');

test('state directory cache is unreleased and is not a CDN HTML cache', () => {
  assert.equal(STATE_DIRECTORY_CACHE_RELEASED, false);
  const source = readFileSync(join(root, 'lib/directory/state-browse-cache.ts'), 'utf8');
  assert.equal(source.includes('s-maxage'), false);
  assert.equal(source.includes('Cache-Control'), false);
  assert.equal(source.includes('unstable_cache'), false);
  const page = readFileSync(join(root, 'app/directory/page.tsx'), 'utf8');
  assert.equal(page.includes('state-browse-cache'), false);
  assert.match(stateDirectoryEligibilityPolicy(), new RegExp(CLASSIFICATION_REGISTRY_VERSION));
});

test('only allow-listed anonymous state browsing is cacheable', () => {
  clearStateDirectoryCache();
  const policy = stateDirectoryEligibilityPolicy();
  const key = stateDirectoryCacheKey({ state: 'fl', page: 2, sort: 'name' }, policy);
  assert.ok(key);
  assert.match(key, /:FL:2:name:$/);
  assert.match(key, new RegExp(CLASSIFICATION_REGISTRY_VERSION));
  assert.equal(stateDirectoryCacheKey({ state: 'FL', zip: '33101' }, policy), null);
  assert.equal(stateDirectoryCacheKey({ state: 'FL', q: 'brightway' }, policy), null);
  assert.equal(stateDirectoryCacheKey({ state: 'FL', insuranceContext: 'medicare' }, policy), null);
  assert.equal(stateDirectoryCacheKey({ state: 'FL', requestedPlace: 'Miami' }, policy), null);
  assert.equal(stateDirectoryCacheKey({ state: 'FL', minRating: '4' }, policy), null);
  assert.equal(stateDirectoryCacheKey({ state: 'FL', appointments: 'true' }, policy), null);
  assert.equal(stateDirectoryCacheKey({ state: 'FL', type: 'health' }, policy), null);
  assert.equal(stateDirectoryCacheKey({ state: 'FL', verified: 'false' }, policy), null);
  assert.equal(stateDirectoryCacheKey({ state: 'FL', page: 21 }, policy), null);
  assert.equal(stateDirectoryCacheKey({ state: 'ZZ' }, policy), null);
  assert.ok(stateDirectoryCacheKey({ state: 'OH', specialty: 'Health' }, policy));
  assert.equal(stateDirectoryCacheKey({ state: 'OH', specialty: 'Not a specialty' }, policy), null);
  assert.notEqual(
    stateDirectoryCacheKey({ state: 'FL' }, policy),
    stateDirectoryCacheKey({ state: 'FL' }, `${policy}:next`)
  );
});

test('ZIP scope stays on the generated address column', () => {
  const calls: Array<[string, string]> = [];
  const query = {
    eq(field: string, value: string) {
      calls.push([field, value]);
      return this;
    },
  };
  applyDirectoryZipScope(query, '33101');
  assert.deepEqual(calls, [['address_zip', '33101']]);
});

test('a failed source read is not stored as an empty result', async () => {
  clearStateDirectoryCache();
  const key = stateDirectoryCacheKey({ state: 'FL' })!;
  await assert.rejects(
    readCachedStateDirectory(key, async () => {
      throw new Error('directory source unavailable');
    }, { allowUnreleased: true })
  );
  assert.equal(stateDirectoryCacheSize(), 0);

  let loads = 0;
  const first = await readCachedStateDirectory(key, async () => {
    loads += 1;
    return { providers: ['kept'], total: 1 };
  }, { now: 1_000, allowUnreleased: true });
  assert.equal(first.cached, false);
  assert.equal(loads, 1);

  const hit = await readCachedStateDirectory(key, async () => {
    loads += 1;
    return { providers: [], total: 0 };
  }, { now: 1_000 + 1_000, allowUnreleased: true });
  assert.equal(hit.cached, true);
  assert.deepEqual(hit.value.providers, ['kept']);
  assert.equal(loads, 1);

  await assert.rejects(
    readCachedStateDirectory(key, async () => {
      throw new Error('directory source unavailable');
    }, { now: 1_000 + 120_000, allowUnreleased: true })
  );
  assert.equal(stateDirectoryCacheSize(), 1);
  const still = await readCachedStateDirectory(key, async () => {
    loads += 1;
    return { providers: ['kept'], total: 1 };
  }, { now: 1_000 + 120_000, allowUnreleased: true });
  assert.equal(still.cached, false);
  assert.deepEqual(still.value.providers, ['kept']);
});

test('an unreleased cache does not store directory pages', async () => {
  clearStateDirectoryCache();
  const key = stateDirectoryCacheKey({ state: 'NC', page: 1 })!;
  let loads = 0;
  await readCachedStateDirectory(key, async () => {
    loads += 1;
    return { total: 3 };
  });
  await readCachedStateDirectory(key, async () => {
    loads += 1;
    return { total: 3 };
  });
  assert.equal(loads, 2);
  assert.equal(stateDirectoryCacheSize(), 0);
});
