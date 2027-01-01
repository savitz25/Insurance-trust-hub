import React from 'react';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DirectoryHubCountRow,
  DirectoryStateCountChip,
} from '@/components/directory-count-entry';
import {
  readyDirectoryCountValue,
  shouldShowDirectoryCountEntry,
} from './count-visibility';
import type { HeadCount } from '@/lib/dfs/provider-count';

const readyPositive: HeadCount = { value: 42, asOf: 1_700_000_000_000, stale: false };
const readyZero: HeadCount = { value: 0, asOf: 1_700_000_000_000, stale: false };
const unavailable: HeadCount = { unavailable: true };

test('directory count visibility hides only a ready zero', () => {
  assert.equal(shouldShowDirectoryCountEntry(readyPositive), true);
  assert.equal(shouldShowDirectoryCountEntry(readyZero), false);
  assert.equal(shouldShowDirectoryCountEntry(unavailable), true);
  assert.equal(readyDirectoryCountValue(readyPositive), 42);
  assert.equal(readyDirectoryCountValue(readyZero), 0);
  assert.equal(readyDirectoryCountValue(unavailable), null);
});

test('state chips render a ready count, hide a ready zero, and keep an unavailable count', () => {
  const readyHtml = renderToStaticMarkup(
    <DirectoryStateCountChip
      href="/directory?state=MS&verified=true"
      label="Mississippi (MID)"
      count={readyPositive}
      active={false}
    />
  );
  assert.equal(readyHtml.includes('Mississippi (MID)'), true);
  assert.equal(readyHtml.includes('42'), true);
  assert.equal(readyHtml.includes('count temporarily unavailable'), false);

  const zeroHtml = renderToStaticMarkup(
    <DirectoryStateCountChip
      href="/directory?state=MS&verified=true"
      label="Mississippi (MID)"
      count={readyZero}
      active={false}
    />
  );
  assert.equal(zeroHtml, '');

  const missingHtml = renderToStaticMarkup(
    <DirectoryStateCountChip
      href="/directory?state=NC&verified=true"
      label="North Carolina (NC DOI)"
      count={unavailable}
      active={false}
    />
  );
  assert.equal(missingHtml.includes('North Carolina (NC DOI)'), true);
  assert.equal(missingHtml.includes('count temporarily unavailable'), true);
  assert.equal(missingHtml.includes('>0<'), false);
  assert.equal(/>\d[\d,]*</.test(missingHtml), false);
});

test('hub rows render a ready count, hide a ready zero, and keep an unavailable count', () => {
  const readyHtml = renderToStaticMarkup(
    <DirectoryHubCountRow
      href="/hubs/mississippi/jackson"
      displayName="Jackson metro"
      count={readyPositive}
    />
  );
  assert.equal(readyHtml.includes('Jackson metro'), true);
  assert.equal(readyHtml.includes('42'), true);
  assert.equal(readyHtml.includes('count temporarily unavailable'), false);

  const zeroHtml = renderToStaticMarkup(
    <DirectoryHubCountRow
      href="/hubs/mississippi/jackson"
      displayName="Jackson metro"
      count={readyZero}
    />
  );
  assert.equal(zeroHtml, '');

  const missingHtml = renderToStaticMarkup(
    <DirectoryHubCountRow
      href="/hubs/nevada/reno"
      displayName="Reno"
      count={unavailable}
    />
  );
  assert.equal(missingHtml.includes('Reno'), true);
  assert.equal(missingHtml.includes('count temporarily unavailable'), true);
  assert.equal(missingHtml.includes('>0<'), false);
  assert.equal(/>\d[\d,]*</.test(missingHtml), false);
});

test('directory page carries unavailable counts through to chips and hub rows', () => {
  const page = readFileSync(join(process.cwd(), 'app/directory/page.tsx'), 'utf8');
  assert.equal(page.includes('? flCount.value : 0'), false);
  assert.equal(page.includes('? msCount.value : 0'), false);
  assert.equal(page.includes('isReadyCount(row.total) && row.total.value > 0'), false);
  assert.match(page, /shouldShowDirectoryCountEntry\(njCount\)/);
  assert.match(page, /shouldShowDirectoryCountEntry\(ncCount\)/);
  assert.match(page, /shouldShowDirectoryCountEntry\(msCount\)/);
  assert.match(page, /DirectoryStateCountChip/);
  assert.match(page, /DirectoryHubCountRow/);
  assert.match(page, /skipLaunchFanout \? null : await loadDirectoryLaunchNav\(\)/);
});
