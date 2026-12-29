import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countFromResult, presentInsuranceAccountActivity } from './account-activity';

test('failed count reads show unavailable, never 0', () => {
  const counted = presentInsuranceAccountActivity({
    providers: 2,
    baskets: 0,
    calculators: 1,
    comparisons: 3,
    sessions: 4,
    wallets: 1,
    reviews: 0,
  });
  const providers = counted.find((item) => item.id === 'providers');
  const baskets = counted.find((item) => item.id === 'baskets');
  assert.equal(providers?.status, 'counted');
  if (providers?.status === 'counted') assert.equal(providers.value, 2);
  assert.equal(baskets?.status, 'counted');
  if (baskets?.status === 'counted') assert.equal(baskets.value, 0);

  const failed = presentInsuranceAccountActivity(null);
  for (const id of ['providers', 'baskets', 'calculators', 'comparisons', 'sessions', 'wallets', 'reviews']) {
    const metric = failed.find((item) => item.id === id);
    assert.equal(metric?.status, 'unavailable');
    if (metric?.status === 'unavailable') {
      assert.match(metric.reason, /not zero/i);
      assert.equal(JSON.stringify(metric).includes('"value":0'), false);
    }
  }
  assert.equal(failed.find((item) => item.id === 'device')?.status, 'unavailable');
});

test('a query error is unavailable rather than an empty count', () => {
  assert.equal(countFromResult({ error: { message: 'timeout' }, count: 0, data: [] }), null);
  assert.equal(countFromResult({ count: 4 }), 4);
  assert.equal(countFromResult({ data: [{ id: '1' }, { id: '2' }] }), 2);
  assert.equal(countFromResult({}), null);
});
