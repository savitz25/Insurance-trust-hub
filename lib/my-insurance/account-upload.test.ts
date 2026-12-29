import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleInsuranceAuthIdentity } from './account-tab';
import {
  accountFlightApplies,
  captureAccountFlight,
  cloudReadMatchesTab,
  cloudWriteDecision,
  normalizeCloudSlugList,
  uploadStopped,
  welcomeCloudListApplies,
} from './account-upload';
import { ACTIVE_PARTITION_KEY } from './device-partition';
import { ACCOUNT_EPOCH_KEY, readAccountEpoch } from './plan-owner';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';

function installBrowser() {
  const session = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: {
      getItem: (key: string) => (session.has(key) ? session.get(key)! : null),
      setItem: (key: string, value: string) => {
        session.set(key, value);
      },
      removeItem: (key: string) => {
        session.delete(key);
      },
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: {
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return true;
      },
    },
    configurable: true,
  });
}

test('welcomeCloudListApplies reads the account when the list arrives', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  assert.equal(welcomeCloudListApplies(ACCOUNT_A), true);
  handleInsuranceAuthIdentity(null);
  assert.equal(welcomeCloudListApplies(ACCOUNT_A), false);
  handleInsuranceAuthIdentity(ACCOUNT_B);
  assert.equal(welcomeCloudListApplies(ACCOUNT_A), false);
});

test('cloudWriteDecision rejects a mismatched expected account', () => {
  assert.deepEqual(cloudWriteDecision(null, ACCOUNT_A), { ok: false, error: 'Sign in required' });
  assert.deepEqual(cloudWriteDecision(ACCOUNT_B, ACCOUNT_A), { ok: false, error: 'account_mismatch' });
  assert.deepEqual(cloudWriteDecision(ACCOUNT_A, null), { ok: false, error: 'account_mismatch' });
  assert.deepEqual(cloudWriteDecision(ACCOUNT_A, ACCOUNT_A), { ok: true });
});

test('in-flight work aborts after sign-out and after A-to-B', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  const started = captureAccountFlight();
  assert.equal(accountFlightApplies(started), true);
  assert.equal(uploadStopped(ACCOUNT_A, ACCOUNT_A), false);

  handleInsuranceAuthIdentity(null);
  assert.equal(accountFlightApplies(started), false);
  assert.equal(uploadStopped(ACCOUNT_A, null), true);
  assert.equal(sessionStorage.getItem(ACTIVE_PARTITION_KEY), null);

  handleInsuranceAuthIdentity(ACCOUNT_A);
  const fromA = captureAccountFlight();
  handleInsuranceAuthIdentity(ACCOUNT_B);
  assert.equal(accountFlightApplies(fromA), false);
  assert.equal(uploadStopped(ACCOUNT_A, ACCOUNT_B), true);
  assert.notEqual(readAccountEpoch(), fromA.epoch);
  assert.ok(sessionStorage.getItem(ACCOUNT_EPOCH_KEY));
});

test('cloudReadMatchesTab drops a payload listed for a different account', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  const started = captureAccountFlight();
  assert.equal(cloudReadMatchesTab(started, ACCOUNT_A), true);
  assert.equal(cloudReadMatchesTab(started, ACCOUNT_B), false);
  assert.equal(cloudReadMatchesTab(started, undefined), false);
  assert.equal(cloudReadMatchesTab(started, null), false);
  handleInsuranceAuthIdentity(ACCOUNT_B);
  assert.equal(cloudReadMatchesTab(started, ACCOUNT_A), false);
});

test('normalizeCloudSlugList accepts both array and object cloud lists', () => {
  assert.deepEqual(normalizeCloudSlugList(['a', 'b']), { slugs: ['a', 'b'] });
  assert.deepEqual(normalizeCloudSlugList({ accountId: ACCOUNT_A, slugs: ['a'] }), {
    accountId: ACCOUNT_A,
    slugs: ['a'],
  });
});

test('cloudWriteDecision rejects a missing expected account id', () => {
  assert.deepEqual(cloudWriteDecision(ACCOUNT_A, undefined), { ok: false, error: 'account_mismatch' });
  assert.deepEqual(cloudWriteDecision(ACCOUNT_A, ''), { ok: false, error: 'account_mismatch' });
});
