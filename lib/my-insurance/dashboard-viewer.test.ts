import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dashboardDataChoice } from './dashboard-viewer';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';

test('dashboard never shows another user payload', () => {
  const other = dashboardDataChoice({
    dataUserId: ACCOUNT_A,
    userId: ACCOUNT_B,
    demo: false,
    initialDataUserId: ACCOUNT_A,
    previousUserId: ACCOUNT_A,
  });
  assert.equal(other.showUserId, null);
  assert.equal(other.clearSelection, true);

  const owned = dashboardDataChoice({
    dataUserId: ACCOUNT_B,
    userId: ACCOUNT_B,
    demo: false,
    initialDataUserId: ACCOUNT_A,
    previousUserId: ACCOUNT_B,
  });
  assert.equal(owned.showUserId, ACCOUNT_B);
  assert.equal(owned.clearSelection, false);

  const signedOut = dashboardDataChoice({
    dataUserId: ACCOUNT_A,
    userId: null,
    demo: false,
    initialDataUserId: ACCOUNT_A,
    previousUserId: ACCOUNT_A,
  });
  assert.equal(signedOut.showUserId, null);
  assert.equal(signedOut.clearSelection, true);
});
