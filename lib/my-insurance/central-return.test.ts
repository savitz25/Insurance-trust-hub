import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  centralReturnFromNextPath,
  centralReturnRuntime,
  myInsurancePathWithReturn,
  safeCentralReturn,
} from './central-return';

test('accepts the My TrustHub home and account paths', () => {
  assert.equal(safeCentralReturn('https://www.asktrusthub.com/my'), 'https://www.asktrusthub.com/my');
  assert.equal(safeCentralReturn('https://asktrusthub.com/my/saved'), 'https://asktrusthub.com/my/saved');
  assert.equal(safeCentralReturn('https://www.asktrusthub.com/my/you'), 'https://www.asktrusthub.com/my/you');
  assert.equal(
    safeCentralReturn('https://www.asktrusthub.com/my/profile-save'),
    'https://www.asktrusthub.com/my/profile-save',
  );
});

test('drops Move and Insurance hub paths that 404 today', () => {
  assert.equal(safeCentralReturn('https://www.asktrusthub.com/my/hubs/move'), null);
  assert.equal(safeCentralReturn('https://www.asktrusthub.com/my/hubs/insurance'), null);
  assert.equal(myInsurancePathWithReturn('https://www.asktrusthub.com/my/hubs/move'), '/my-insurance');
  assert.equal(myInsurancePathWithReturn('https://www.asktrusthub.com/my/hubs/insurance'), '/my-insurance');
});

test('unsafe mth_return values are dropped', () => {
  assert.equal(safeCentralReturn('https://evil.example/my'), null);
  assert.equal(safeCentralReturn('https://www.asktrusthub.com/research-services'), null);
  assert.equal(safeCentralReturn('https://user:secret@www.asktrusthub.com/my'), null);
  assert.equal(safeCentralReturn('javascript:alert(1)'), null);
  assert.equal(safeCentralReturn('/my'), null);
  assert.equal(safeCentralReturn(undefined), null);
  assert.equal(myInsurancePathWithReturn('https://evil.example/my'), '/my-insurance');
  assert.equal(
    centralReturnFromNextPath('/my-insurance?mth_return=https%3A%2F%2Fevil.example%2Fmy'),
    null,
  );
  assert.equal(centralReturnFromNextPath('https://evil.example/my-insurance'), null);
});

test('drops the query and keeps only approved Ask account paths', () => {
  const project = 'https://asktrusthub.com/my/sessions/11111111-1111-4111-8111-111111111111';
  assert.equal(
    safeCentralReturn('https://www.asktrusthub.com/my/saved?next=/my/sign-in&notice=1'),
    'https://www.asktrusthub.com/my/saved',
  );
  assert.equal(safeCentralReturn('https://www.asktrusthub.com/my/sign-in?next=/my'), null);
  assert.equal(safeCentralReturn(`${project}#section`), project);
  assert.equal(
    myInsurancePathWithReturn('https://www.asktrusthub.com/my/saved?x=1'),
    '/my-insurance?mth_return=https%3A%2F%2Fwww.asktrusthub.com%2Fmy%2Fsaved',
  );
});

test('production rejects localhost, loopback, and staging', () => {
  assert.equal(safeCentralReturn('http://localhost:3000/my'), null);
  assert.equal(safeCentralReturn('http://127.0.0.1:3000/my', 'production'), null);
  assert.equal(safeCentralReturn('https://conumers-trust-hub.vercel.app/my'), null);
  assert.equal(safeCentralReturn('http://localhost:3000/my', 'development'), 'http://localhost:3000/my');
  assert.equal(
    safeCentralReturn('https://conumers-trust-hub.vercel.app/my/profile-save', 'preview'),
    'https://conumers-trust-hub.vercel.app/my/profile-save',
  );
  assert.equal(centralReturnRuntime({ NODE_ENV: 'production', VERCEL_ENV: 'preview' }), 'preview');
  assert.equal(centralReturnRuntime({ NODE_ENV: 'production' }), 'production');
  assert.equal(centralReturnRuntime({}), 'production');
});
