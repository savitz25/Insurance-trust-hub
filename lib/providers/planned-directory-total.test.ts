import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { boundPlannedDirectoryTotal } from './planned-directory-total';

test('empty page-1 with a planned overestimate is total 0', () => {
  const bounded = boundPlannedDirectoryTotal({
    offset: 0,
    limit: 48,
    pageLength: 0,
    plannedCount: 812,
  });
  assert.equal(bounded.total, 0);
  assert.equal(bounded.approximate, false);
});

test('short final page uses offset + page length, not the planned count', () => {
  const bounded = boundPlannedDirectoryTotal({
    offset: 192,
    limit: 48,
    pageLength: 20,
    plannedCount: 812,
  });
  assert.equal(bounded.total, 212);
  assert.equal(bounded.approximate, false);
});

test('empty tail page is not advertised past the last row', () => {
  const bounded = boundPlannedDirectoryTotal({
    offset: 240,
    limit: 48,
    pageLength: 0,
    plannedCount: 812,
  });
  assert.equal(bounded.total, 240);
  assert.equal(bounded.approximate, false);
});

test('full page with planned count at or below the page end keeps a next page', () => {
  const bounded = boundPlannedDirectoryTotal({
    offset: 984,
    limit: 24,
    pageLength: 24,
    plannedCount: 998,
  });
  assert.equal(bounded.total > 984 + 24, true);
  assert.equal(bounded.total, 1009);
  assert.equal(bounded.approximate, true);
});

test('full page with planned count above the page end keeps the estimate as approximate', () => {
  const bounded = boundPlannedDirectoryTotal({
    offset: 0,
    limit: 48,
    pageLength: 48,
    plannedCount: 812,
  });
  assert.equal(bounded.total, 812);
  assert.equal(bounded.approximate, true);
});

test('queries.ts still uses planned count only', () => {
  const queries = readFileSync(join(process.cwd(), 'lib/providers/queries.ts'), 'utf8');
  assert.match(queries, /count: 'planned'/);
  assert.equal(queries.includes("count: 'exact'"), false);
  assert.match(queries, /boundPlannedDirectoryTotal/);
});

test('directory controls never render Showing 1– on an empty page', () => {
  const src = readFileSync(
    join(process.cwd(), 'components/directory-controls.tsx'),
    'utf8'
  );
  assert.match(src, /emptyPage/);
  assert.match(src, /!emptyPage &&/);
  assert.match(src, /formatDirectoryTotalLabel/);
});
