import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  durableImportAttemptId,
  ownsImportCandidate,
  planNamedImport,
  providerAttemptName,
} from './guest-import-plan';
import { filterGuestRowsForAccountUpload } from './local-merge';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';
const ATTEMPT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

test('signing in as B never uploads rows that belong to A', () => {
  const rows = [
    { providerSlug: 'a', owner: ACCOUNT_A },
    { providerSlug: 'guest', owner: 'guest' },
    { providerSlug: 'orphan', cloudId: ACCOUNT_A },
    { providerSlug: 'legacy-unlabelled' },
    { providerSlug: 'b', owner: ACCOUNT_B },
  ];
  const eligible = filterGuestRowsForAccountUpload(rows, ACCOUNT_B);
  assert.deepEqual(
    eligible.map((row) => row.providerSlug),
    ['guest', 'b'],
  );
});

test('retry-safe import uses attempt names without import_attempt_id', () => {
  const storage = new Map<string, string>();
  const store = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
  };
  const first = durableImportAttemptId(store, '["slug-a"]', () => ATTEMPT);
  const second = durableImportAttemptId(store, '["slug-a"]', () => 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  assert.equal(first, ATTEMPT);
  assert.equal(second, ATTEMPT);
  const name = providerAttemptName(ATTEMPT);
  assert.equal(
    ownsImportCandidate(
      { userId: ACCOUNT_A, name },
      { userId: ACCOUNT_A, attemptId: ATTEMPT, attemptName: name, columnPresent: false },
    ),
    true,
  );
  assert.equal(
    ownsImportCandidate(
      { userId: ACCOUNT_B, name },
      { userId: ACCOUNT_A, attemptId: ATTEMPT, attemptName: name, columnPresent: false },
    ),
    false,
  );
  const plan = planNamedImport(
    [{ id: 'row-1', name, userId: ACCOUNT_A }],
    ATTEMPT,
    ACCOUNT_A,
  );
  assert.deepEqual(plan, { action: 'reuse', rowId: 'row-1' });
});
