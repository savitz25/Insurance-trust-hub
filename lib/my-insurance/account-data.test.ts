import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assertCallerId, callerOwnedRows, firstExportReadError } from './account-data';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';

test('export and delete touch only the caller rows', () => {
  const rows = [
    { id: '1', user_id: ACCOUNT_A, name: 'A' },
    { id: '2', user_id: ACCOUNT_B, name: 'B' },
    { id: '3', user_id: ACCOUNT_A, name: 'A2' },
  ];
  assert.deepEqual(
    callerOwnedRows(rows, ACCOUNT_A).map((row) => row.id),
    ['1', '3'],
  );
  assert.deepEqual(callerOwnedRows(rows, 'not-a-uuid'), []);
  assert.equal(assertCallerId(ACCOUNT_A), ACCOUNT_A);
  assert.throws(() => assertCallerId('person@example.com'));
});

test('account actions cover saved tables, reviews, and no identity tables', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'actions/account.ts'), 'utf8');
  assert.equal(source.includes('consumer_identity_links'), false);
  assert.equal(source.includes("from('reviews')"), true);
  assert.match(source, /reviews[\s\S]*eq\('user_id', userId\)/);
  for (const table of [
    'saved_providers',
    'drug_baskets',
    'drug_basket_items',
    'saved_calculator_results',
    'provider_comparisons',
    'provider_comparison_items',
    'insurance_research_wallets',
    'research_sessions',
    'insurance_user_profiles',
  ]) {
    assert.equal(source.includes(`from('${table}')`), true, `missing ${table}`);
  }
  assert.match(source, /delete\(\)\.eq\('user_id', userId\)/);
  assert.match(source, /callerOwnedRows\(/);
  assert.match(source, /insurance_research_wallets'\)\.select\('user_id'/);
  assert.match(source, /firstExportReadError/);
});

test('a failed export read is visible instead of a partial download', () => {
  const err = firstExportReadError([
    { label: 'providers', error: null },
    { label: 'wallets', error: { message: 'column id does not exist' } },
  ]);
  assert.ok(err);
  assert.match(err.message, /column id does not exist/);
  assert.equal(
    firstExportReadError([
      { label: 'providers', error: null },
      { label: 'wallets', error: null },
    ]),
    null,
  );
});
