import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const harnessDir = path.join(here, 'account-runtime');
const require = createRequire(path.join(root, 'package.json'));
const esbuild = require('esbuild');
let JSDOM;
try {
  ({ JSDOM } = require('jsdom'));
} catch {
  const c7 = createRequire('C:/TrustHub-Work/C7-INS-MTH-ACCOUNTS-001-REVIEW/harness/package.json');
  ({ JSDOM } = c7('jsdom'));
}

const ACCOUNT_A = { id: '11111111-1111-4111-8111-111111111111', email: 'a@test.invalid' };
const ACCOUNT_B = { id: '22222222-2222-4222-8222-222222222222', email: 'b@test.invalid' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const med = {
  id: 'm1',
  name: 'Metformin',
  strength: '500 mg',
  form: 'Tablet',
  dosage: '1 daily',
  quantity: null,
  notes: null,
  sort_order: 0,
};

function resolveSrc(p) {
  for (const ext of ['', '.ts', '.tsx', '.js', '.jsx', '.json', '/index.ts', '/index.tsx']) {
    const f = path.join(root, p) + ext;
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  }
  return null;
}

const bundlePath = path.join(here, '..', '..', 'node_modules', '.cache', 'ith-account-runtime.bundle.js');
fs.mkdirSync(path.dirname(bundlePath), { recursive: true });

async function buildBundle() {
  await esbuild.build({
    entryPoints: [path.join(harnessDir, 'entry.jsx')],
    bundle: true,
    outfile: bundlePath,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    logLevel: 'silent',
    nodePaths: [path.join(root, 'node_modules')],
    define: { 'process.env.NODE_ENV': '"test"', 'process.env': '{}' },
    plugins: [
      {
        name: 'ith-account-runtime-stubs',
        setup(build) {
          build.onResolve({ filter: /^@\/actions\// }, () => ({
            path: path.join(harnessDir, 'stubs-actions.js'),
          }));
          build.onResolve(
            {
              filter:
                /^(next\/navigation|next\/link|sonner|@\/lib\/supabase\/client|@\/lib\/marketplace\/analytics|@\/lib\/analytics\/trusthub)$/,
            },
            () => ({ path: path.join(harnessDir, 'stubs-misc.js') }),
          );
          build.onResolve({ filter: /^@\// }, (args) => {
            const resolved = resolveSrc(args.path.slice(2));
            if (!resolved) return undefined;
            return { path: resolved };
          });
        },
      },
    ],
  });
}

function tab(ls = {}, srv) {
  const { JSDOM: Dom } = { JSDOM };
  const d = new Dom('<!doctype html><body></body>', {
    url: 'https://ins.test/my-insurance',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const w = d.window;
  w.confirm = () => true;
  w.crypto.randomUUID ??= () => globalThis.crypto.randomUUID();
  w.structuredClone = structuredClone;
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, v);
  w.__srv = srv;
  w.eval(fs.readFileSync(bundlePath, 'utf8'));
  return {
    w,
    ls: () => Object.fromEntries(Object.entries({ ...w.localStorage })),
    mount: (p, i) => w.__mount(p, i),
    close: () => w.close(),
  };
}

const srv = (o = {}) => ({ user: null, cloud: {}, log: [], delay: 0, ...o });
const cl = (o = {}) => ({ providers: [], sessions: [], calcs: [], basket: null, wallet: null, ...o });
const click = (m, re) => {
  const b = [...m.el.querySelectorAll('button')].find((btn) => re.test(btn.textContent));
  if (!b) throw new Error('no button ' + re + ' in: ' + m.el.textContent.slice(0, 300));
  b.click();
};
const baseKeys = (ls) =>
  Object.fromEntries(Object.entries(ls).filter(([k]) => !k.includes('::acct:') && /^ith/.test(k)));

await buildBundle();

test('prescription component does not copy cloud meds onto the shared key', async () => {
  const s = srv({
    user: ACCOUNT_A,
    cloud: { [ACCOUNT_A.id]: cl({ basket: { id: 'b', user_id: ACCOUNT_A.id, name: 'rx', items: [med] } }), [ACCOUNT_B.id]: cl() },
  });
  const t = tab({}, s);
  const m = t.mount('rx');
  await wait(250);
  assert.match(m.el.textContent, /1 medication/);
  s.user = null;
  await t.w.__mi.signOutLocal();
  await wait(150);
  assert.match(m.el.textContent, /0 medications|list is empty/i);
  const ls = t.ls();
  t.close();
  assert.equal(ls['ith:prescription-basket:v1']?.includes('Metformin') ?? false, false);
  const g = tab(ls, s);
  const gm = g.mount('rx');
  await wait(150);
  assert.match(gm.el.textContent, /0 medications|list is empty/i);
  assert.equal(g.ls()['ith:prescription-basket:v1']?.includes('Metformin') ?? false, false);
  g.close();
  s.user = ACCOUNT_B;
  const b = tab(ls, s);
  const bm = b.mount('rx');
  await wait(250);
  assert.match(bm.el.textContent, /0 medications|list is empty/i);
  assert.equal(
    (b.ls()['ith:prescription-basket:v1']?.includes('Metformin') ?? false) ||
      Object.entries(b.ls()).some(
        ([k, v]) => k.includes(ACCOUNT_B.id) && String(v).includes('Metformin'),
      ),
    false,
  );
  b.close();
});

test('sign-out while provider data is loading does not leak A onto guest keys', async () => {
  const s = srv({
    user: ACCOUNT_A,
    delay: 80,
    cloud: { [ACCOUNT_A.id]: cl({ providers: [{ provider_slug: 'a-private', provider_name: 'A Private' }] }), [ACCOUNT_B.id]: cl() },
  });
  const t = tab({}, s);
  const m = t.mount('dash', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
  await wait(400);
  t.w.dispatchEvent(new t.w.Event('focus'));
  await wait(40);
  await t.w.__mi.signOutLocal();
  await wait(400);
  assert.equal(m.el.textContent.includes(ACCOUNT_A.email), false);
  const ls = t.ls();
  t.close();
  const leaked = Object.entries(baseKeys(ls)).filter(([, v]) => String(v).includes('a-private'));
  assert.equal(leaked.length, 0);
});

test('A-to-B switch while wallet is loading does not write A into B', async () => {
  const s = srv({
    user: ACCOUNT_A,
    delay: 80,
    cloud: {
      [ACCOUNT_A.id]: cl({
        wallet: {
          version: 1,
          updatedAt: 't',
          plans: [],
          doctors: [],
          drugs: [{ id: 'a1', rxcui: '1', name: 'A-private', savedAt: 't' }],
          preferences: {},
          notes: 'a-private',
        },
      }),
      [ACCOUNT_B.id]: cl(),
    },
  });
  const t = tab({}, s);
  t.mount('wallet');
  await wait(80);
  s.user = ACCOUNT_B;
  t.w.__client.auth.getUser = async () => ({ data: { user: ACCOUNT_B } });
  if (t.w.__mi) await t.w.__mi.signOutLocal();
  s.user = ACCOUNT_B;
  for (const cb of t.w.__client.cbs) cb('SIGNED_IN', { user: ACCOUNT_B });
  await wait(400);
  const ls = t.ls();
  t.close();
  assert.equal(ls['ith:research-wallet:v1']?.includes('a-private') ?? false, false);
  assert.equal(s.cloud[ACCOUNT_B.id].wallet?.notes === 'a-private', false);
});

test('late sign-in check after sign-out does not restore A', async () => {
  const s = srv({
    user: ACCOUNT_A,
    authDelay: 150,
    cloud: { [ACCOUNT_A.id]: cl({ providers: [{ provider_slug: 'a-private', provider_name: 'A' }] }) },
  });
  const t = tab({}, s);
  const m = t.mount('dash', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
  await wait(500);
  t.w.dispatchEvent(new t.w.Event('focus'));
  await wait(20);
  click(m, /^\s*Sign out/);
  await wait(500);
  assert.equal(t.w.sessionStorage.getItem('ith-active-account-partition'), null);
  assert.equal(m.el.textContent.includes(ACCOUNT_A.email), false);
  t.close();
});

test('older unlabelled device data is not uploaded to B', async () => {
  const s = srv({ user: ACCOUNT_B, cloud: { [ACCOUNT_B.id]: cl() } });
  const ls = {
    'ith-my-insurance-saved-providers-v1': JSON.stringify([
      { providerSlug: 'live-unlabelled', providerName: 'Live', savedAt: 't' },
    ]),
  };
  const t = tab(ls, s);
  t.mount('dash');
  await wait(400);
  t.close();
  assert.equal(
    s.cloud[ACCOUNT_B.id].providers.some((p) => p.provider_slug === 'live-unlabelled'),
    false,
  );
});

test('refocus does not re-import or duplicate research sessions', async () => {
  const s = srv({ user: ACCOUNT_A, cloud: { [ACCOUNT_A.id]: cl() } });
  const t = tab({}, s);
  const m = t.mount('sess');
  await wait(200);
  click(m, /Save research session/);
  await wait(150);
  const savedOnce = s.cloud[ACCOUNT_A.id].sessions.length;
  for (let i = 0; i < 5; i++) {
    t.w.dispatchEvent(new t.w.Event('focus'));
    await wait(80);
  }
  t.close();
  assert.equal(s.cloud[ACCOUNT_A.id].sessions.length, savedOnce);
});

test('unsaving an agency sticks across refocus', async () => {
  const s = srv({ cloud: { [ACCOUNT_A.id]: cl() } });
  const g = tab({}, s);
  const gm = g.mount('save');
  await wait(120);
  click(gm, /Save/);
  await wait(120);
  g.w.sessionStorage.clear();
  const ls = g.ls();
  g.close();
  s.user = ACCOUNT_A;
  const t = tab(ls, s);
  const m = t.mount('save');
  await wait(300);
  click(m, /Saved|Unsave|Remove/);
  await wait(150);
  t.w.dispatchEvent(new t.w.Event('focus'));
  await wait(250);
  t.close();
  assert.equal(s.cloud[ACCOUNT_A.id].providers.some((p) => p.provider_slug === 'x-agency'), false);
});
