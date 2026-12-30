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
  const b = [...m.el.querySelectorAll('button')].find(
    (btn) => re.test(btn.textContent) || re.test(btn.getAttribute('aria-label') || ''),
  );
  if (!b) throw new Error('no button ' + re + ' in: ' + m.el.textContent.slice(0, 300));
  b.click();
};
const waitUntilEnabled = async (t, m, ms = 2000) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const btn = [...m.el.querySelectorAll('button')].find((b) => !b.disabled);
    if (t.w.__mi && !t.w.__mi.loading && btn) return;
    await wait(20);
  }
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
  await wait(700);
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
  await waitUntilEnabled(g, gm);
  click(gm, /Save/);
  await wait(120);
  g.w.sessionStorage.clear();
  const ls = g.ls();
  g.close();
  s.user = ACCOUNT_A;
  const t = tab(ls, s);
  const m = t.mount('save');
  await wait(700);
  click(m, /Saved|Unsave|Remove/);
  await wait(150);
  t.w.dispatchEvent(new t.w.Event('focus'));
  await wait(250);
  t.close();
  assert.equal(s.cloud[ACCOUNT_A.id].providers.some((p) => p.provider_slug === 'x-agency'), false);
});

const visit = async (ls, s, user, page, fn, ms = 350) => {
  s.user = user;
  const t = tab(ls, s);
  const m = t.mount(page, user ? { userId: user.id, savedProviders: [], email: user.email } : null);
  await wait(ms);
  if (fn) await fn(t, m);
  await wait(200);
  const out = t.ls();
  t.close();
  return out;
};

test('lagging tab on A does not write A wallet or rx into B', async () => {
  const w = (n) => ({
    version: 1,
    updatedAt: 't',
    plans: [],
    doctors: [{ id: 'd' + n, npi: '123456789' + n, name: 'Dr ' + n, savedAt: 't' }],
    drugs: [],
    preferences: {},
    notes: n + ' notes',
  });
  const s = srv({
    user: ACCOUNT_A,
    authDelay: 150,
    cloud: {
      [ACCOUNT_A.id]: cl({ wallet: w('0') }),
      [ACCOUNT_B.id]: cl({ wallet: w('9') }),
    },
  });
  const t = tab({}, s);
  const m = t.mount('dash', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
  await wait(900);
  s.user = ACCOUNT_B;
  const before = (s.cloud[ACCOUNT_B.id].wallet.doctors || []).map((d) => d.name);
  t.w.dispatchEvent(new t.w.Event('focus'));
  click(m, /Sync cloud/);
  await wait(700);
  t.close();
  const names = (wallet) =>
    JSON.parse(JSON.stringify((wallet?.doctors || []).map((d) => String(d.name))));
  assert.deepEqual(JSON.parse(JSON.stringify(before.map(String))), ['Dr 9']);
  assert.deepEqual(names(s.cloud[ACCOUNT_B.id].wallet), ['Dr 9']);
  assert.equal(String(s.cloud[ACCOUNT_B.id].wallet.notes || ''), '9 notes');
});

test('lagging tab on A does not save A prescriptions onto B', async () => {
  const z = (n) => ({ ...med, id: n, name: n });
  const s = srv({
    user: ACCOUNT_A,
    authDelay: 150,
    cloud: {
      [ACCOUNT_A.id]: cl({ basket: { id: 'b', user_id: ACCOUNT_A.id, name: 'rx', items: [z('MedA')] } }),
      [ACCOUNT_B.id]: cl({ basket: { id: 'b2', user_id: ACCOUNT_B.id, name: 'rx', items: [z('MedB')] } }),
    },
  });
  const t = tab({}, s);
  const m = t.mount('rx');
  await wait(700);
  s.user = ACCOUNT_B;
  t.w.dispatchEvent(new t.w.Event('focus'));
  click(m, /Save to My Insurance|^\s*Save/);
  await wait(700);
  t.close();
  assert.deepEqual(
    s.cloud[ACCOUNT_B.id].basket.items.map((i) => i.name),
    ['MedB'],
  );
});

test('guest data imported into A is not imported into B', async () => {
  const s = srv({ cloud: { [ACCOUNT_A.id]: cl(), [ACCOUNT_B.id]: cl() } });
  let ls = await visit({}, s, null, 'save', async (t, m) => {
    click(m, /Save/);
    await wait(80);
    t.w.__ST.addToolSnapshot({ toolId: 'aca_subsidy', title: 'Calc G', summary: 's', href: '/x' });
    t.w.__W.upsertWalletDoctor({ npi: '1234567890', name: 'Dr Private' });
    t.w.__W.updateWalletNotes('G notes');
  });
  ls = await visit(ls, s, null, 'sess', async (t, m) => click(m, /Save research session/));
  ls = await visit(ls, s, ACCOUNT_A, 'dash', async (t) => {
    await t.w.__mi.signOutLocal();
    await wait(100);
  }, 600);
  const aCloud = s.cloud[ACCOUNT_A.id];
  await visit(ls, s, ACCOUNT_B, 'dash', null, 600);
  const bCloud = s.cloud[ACCOUNT_B.id];
  assert.equal((aCloud.providers || []).some((p) => p.provider_slug === 'x-agency'), true);
  assert.equal((bCloud.providers || []).some((p) => p.provider_slug === 'x-agency'), false);
  assert.equal((bCloud.wallet?.doctors || []).some((d) => d.name === 'Dr Private'), false);
  assert.equal(bCloud.wallet?.notes === 'G notes', false);
});

test('unsaving an agency sticks after saving another and reloading', async () => {
  const s = srv({ cloud: { [ACCOUNT_A.id]: cl() } });
  let ls = await visit({}, s, null, 'save', async (t, m) => click(m, /Save/));
  ls = await visit(ls, s, ACCOUNT_A, 'save', async (t, m) => {
    click(m, /Saved|Unsave/);
    await wait(150);
  });
  ls = await visit(ls, s, ACCOUNT_A, 'save2', async (t, m) => {
    click(m, /Save/);
    await wait(150);
  });
  await visit(ls, s, ACCOUNT_A, 'dash');
  assert.deepEqual(
    s.cloud[ACCOUNT_A.id].providers.map((p) => p.provider_slug),
    ['y-agency'],
  );
});

test('navbar sign-out clears browser state before the server sign-out', async () => {
  const s = srv({
    user: ACCOUNT_A,
    cloud: { [ACCOUNT_A.id]: cl({ providers: [{ provider_slug: 'a1', provider_name: 'A1' }] }) },
  });
  const t = tab({}, s);
  const m = t.mount('nav');
  await wait(400);
  assert.equal(t.w.sessionStorage.getItem('ith-active-account-partition'), ACCOUNT_A.id);
  click(m, /Open menu/);
  await wait(50);
  click(m, /Sign out/);
  await wait(400);
  assert.equal(t.w.sessionStorage.getItem('ith-active-account-partition'), null);
  t.close();
});

test('onStore keeps current-account cloud saved indicators', async () => {
  const s = srv({
    user: ACCOUNT_A,
    cloud: { [ACCOUNT_A.id]: cl({ providers: [{ provider_slug: 'cloud-only', provider_name: 'Cloud' }] }) },
  });
  const t = tab({}, s);
  t.mount('dash', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
  await wait(500);
  assert.equal(t.w.__mi.savedProviderSlugs.has('cloud-only'), true);
  t.w.dispatchEvent(new t.w.Event('ith-my-insurance-store'));
  await wait(50);
  assert.equal(t.w.__mi.savedProviderSlugs.has('cloud-only'), true);
  t.close();
});

const realBundlePath = path.join(here, '..', '..', 'node_modules', '.cache', 'ith-account-runtime-real.bundle.js');

async function buildRealBundle() {
  await esbuild.build({
    entryPoints: [path.join(harnessDir, 'entry.jsx')],
    bundle: true,
    outfile: realBundlePath,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    logLevel: 'silent',
    nodePaths: [path.join(root, 'node_modules')],
    define: {
      'process.env.NODE_ENV': '"test"',
      'process.env.NEXT_PUBLIC_SUPABASE_URL': '"https://fakeproj.test.invalid"',
      'process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY': '"anon"',
      'process.env': '{}',
    },
    plugins: [
      {
        name: 'ith-account-runtime-real',
        setup(build) {
          build.onResolve({ filter: /^@\/actions\// }, () => ({
            path: path.join(harnessDir, 'stubs-actions.js'),
          }));
          build.onResolve({ filter: /^@\/lib\/supabase\/client$/ }, (args) => ({
            path: resolveSrc(args.path.slice(2)),
          }));
          build.onResolve(
            {
              filter:
                /^(next\/navigation|next\/link|sonner|@\/lib\/marketplace\/analytics|@\/lib\/analytics\/trusthub)$/,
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

test('loading finishes when the real Supabase client reports sign-in first', async () => {
  await buildRealBundle();
  const W0 = {
    version: 1,
    updatedAt: '2026-12-01',
    plans: [],
    doctors: [{ id: 'd', npi: '1234567890', name: 'Dr Private', savedAt: '2026' }],
    drugs: [],
    preferences: {},
    notes: 'cloud notes',
  };
  const s = srv({
    user: ACCOUNT_A,
    cloud: {
      [ACCOUNT_A.id]: cl({
        providers: [{ provider_slug: 'a1', provider_name: 'A1' }],
        wallet: W0,
      }),
    },
  });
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
  w.TextEncoder = TextEncoder;
  w.TextDecoder = TextDecoder;
  w.Headers = Headers;
  w.Response = Response;
  w.Request = Request;
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = {
    id: ACCOUNT_A.id,
    email: ACCOUNT_A.email,
    aud: 'authenticated',
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-01-01',
  };
  const sess = {
    access_token:
      b64({ alg: 'HS256', typ: 'JWT' }) +
      '.' +
      b64({ sub: ACCOUNT_A.id, exp, aud: 'authenticated' }) +
      '.' +
      Buffer.from('s').toString('base64url'),
    refresh_token: 'r',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    user,
  };
  w.document.cookie = 'sb-fakeproj-auth-token=base64-' + b64(sess) + '; path=/; secure';
  w.fetch = async () => {
    await wait(100);
    return new Response(JSON.stringify(user), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  w.__srv = s;
  w.eval(fs.readFileSync(realBundlePath, 'utf8'));
  w.__mount('dash', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
  await wait(2000);
  assert.equal(w.__mi.loading, false);
  assert.equal(Boolean(w.__mi.user), true);
  w.close();
});

test('lagging A tab does not delete B', async () => {
  const s = srv({
    user: ACCOUNT_A,
    authDelay: 150,
    cloud: { [ACCOUNT_A.id]: cl(), [ACCOUNT_B.id]: cl() },
  });
  const t = tab({}, s);
  const m = t.mount('dash', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
  await wait(900);
  click(m, /Delete account/);
  await wait(80);
  s.user = ACCOUNT_B;
  t.w.dispatchEvent(new t.w.Event('focus'));
  click(m, /Confirm|Yes|permanently/i);
  await wait(500);
  t.close();
  assert.equal(Array.isArray(s.deleted) ? s.deleted.length : 0, 0);
});

test('claimed guest prescriptions combine with the cloud list', async () => {
  const z = (n) => ({ ...med, id: n, name: n });
  const s = srv({
    user: ACCOUNT_A,
    cloud: {
      [ACCOUNT_A.id]: cl({
        basket: { id: 'b', user_id: ACCOUNT_A.id, name: 'rx', items: [z('CloudMed')] },
      }),
    },
  });
  const ls = {
    'ith:prescription-basket:v1': JSON.stringify([
      { ...z('GuestMed'), quantity: undefined, notes: undefined, createdAt: 't', updatedAt: 't', owner: 'guest' },
    ]),
  };
  const t = tab(ls, s);
  const m = t.mount('rx');
  await wait(700);
  assert.equal(m.el.textContent.includes('GuestMed'), true);
  assert.equal(m.el.textContent.includes('CloudMed'), true);
  click(m, /Save to My Insurance|^\s*Save/);
  await wait(400);
  t.close();
  const names = (s.cloud[ACCOUNT_A.id].basket.items || []).map((i) => i.name);
  assert.equal(names.includes('GuestMed'), true);
  assert.equal(names.includes('CloudMed'), true);
});

test('guest wallet claimed on an agency page is gone for B and kept for A', async () => {
  const s = srv({ cloud: { [ACCOUNT_A.id]: cl(), [ACCOUNT_B.id]: cl() } });
  let ls = await visit({}, s, null, 'dash', async (t) => {
    t.w.__W.updateWalletNotes('GUESTNOTE');
    t.w.__W.upsertWalletDoctor({ npi: '8888888888', name: 'GuestDoc' });
  });
  ls = await visit(ls, s, ACCOUNT_A, 'save', async (t) => {
    await t.w.__mi.signOutLocal();
    await wait(120);
  }, 1200);
  assert.equal((ls['ith:research-wallet:v1'] || '').includes('GuestDoc'), false);
  await visit(ls, s, ACCOUNT_B, 'dash', async (_t, m) => {
    assert.equal(m.el.textContent.includes('GuestDoc'), false);
    assert.equal(m.el.textContent.includes('GUESTNOTE'), false);
  }, 1200);
  assert.equal(JSON.stringify(s.cloud[ACCOUNT_B.id].wallet || '').includes('GuestDoc'), false);
  await visit(ls, s, ACCOUNT_A, 'dash', null, 1200);
  assert.equal(JSON.stringify(s.cloud[ACCOUNT_A.id].wallet || '').includes('GuestDoc'), true);
  assert.equal(JSON.stringify(s.cloud[ACCOUNT_A.id].wallet || '').includes('GUESTNOTE'), true);
});

test('prescription save clears the prefetch cache and Retry shows when the load throws', async () => {
  const z = (n) => ({ ...med, id: n, name: n });
  {
    const s = srv({
      user: ACCOUNT_A,
      cloud: {
        [ACCOUNT_A.id]: cl({
          basket: { id: 'b', user_id: ACCOUNT_A.id, name: 'rx', items: [z('MedOne'), z('MedTwo')] },
        }),
      },
    });
    const t = tab({}, s);
    let m = t.mount('rx');
    await wait(700);
    m.el.querySelector('[aria-label="Remove MedTwo"]').click();
    await wait(80);
    click(m, /Save to My Insurance|^\s*Save/);
    await wait(500);
    m.unmount();
    await wait(100);
    m = t.mount('rx');
    await wait(700);
    const names = [...m.el.querySelectorAll('[aria-label^="Remove "]')].map((b) =>
      b.getAttribute('aria-label').slice(7),
    );
    t.close();
    assert.equal(names.map((n) => `${n}`).join('|'), 'MedOne');
    assert.equal(
      s.cloud[ACCOUNT_A.id].basket.items.map((i) => `${i.name}`).join('|'),
      'MedOne',
    );
  }
  {
    const s = srv({
      user: ACCOUNT_A,
      throws: { getDrugBasketAction: 9 },
      cloud: {
        [ACCOUNT_A.id]: cl({
          basket: { id: 'b', user_id: ACCOUNT_A.id, name: 'rx', items: [z('MedOne')] },
        }),
      },
    });
    const t = tab({}, s);
    const m = t.mount('rx');
    await wait(700);
    assert.match(m.el.textContent, /Retry|Try again/i);
    t.close();
  }
});

test('Save plan button blocks when the wallet is full', async () => {
  const s = srv({
    cloud: {
      [ACCOUNT_A.id]: cl({
        wallet: {
          version: 1,
          updatedAt: 't',
          notesOwner: ACCOUNT_A.id,
          plans: Array.from({ length: 40 }, (_, i) => ({
            id: 'p' + i,
            planId: 'P' + i,
            planYear: 2026,
            name: 'PN' + i,
            savedAt: '2025',
            owner: ACCOUNT_A.id,
            source: 'x',
          })),
          doctors: [],
          drugs: [],
          preferences: {},
          notes: 'n',
        },
      }),
    },
  });
  const t = tab({}, s);
  s.user = ACCOUNT_A;
  const m = t.mount('plan', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
  await wait(900);
  click(m, /Save|wallet/i);
  await wait(400);
  assert.match(m.el.textContent, /wallet is full/i);
  assert.equal(/Saved to wallet/.test(m.el.textContent), false);
  assert.equal(JSON.stringify(s.cloud[ACCOUNT_A.id].wallet).includes('New plan'), false);
  t.close();
});

test('guest createPlan details all carry into the account', async () => {
  const s = srv({ cloud: { [ACCOUNT_A.id]: cl() } });
  let ls = await visit({}, s, null, 'save', async (t, m) => {
    await waitUntilEnabled(t, m, 2000);
    t.w.__ST.createPlan({
      label: 'Home plan',
      notes: 'roof notes',
      protectFocus: ['health'],
      location: { zip: '33101', state: 'FL' },
    });
    t.w.__ST.createPlan({
      label: 'Car plan',
      notes: 'car notes',
      protectFocus: ['health'],
      location: { zip: '33101', state: 'FL' },
    });
  }, 700);
  const guestBefore = JSON.parse(ls['ith:my-insurance:v1'] || '{"plans":[]}').plans;
  assert.equal(
    guestBefore.some((p) => p.label === 'Home plan' && p.owner === 'guest'),
    true,
    JSON.stringify(guestBefore.map((p) => [p.label, p.owner])),
  );
  ls = await visit(ls, s, ACCOUNT_A, 'dash', null, 1200);
  const account = JSON.parse(ls['ith:my-insurance:v1::acct:' + ACCOUNT_A.id] || '{"plans":[]}').plans;
  const labels = account.map((p) => p.label);
  const guest = JSON.parse(ls['ith:my-insurance:v1'] || '{"plans":[]}').plans;
  assert.equal(
    labels.includes('Home plan'),
    true,
    JSON.stringify({
      labels,
      guestBefore: guestBefore.map((p) => [p.label, p.owner]),
      guestAfter: guest.map((p) => [p.label, p.owner]),
    }),
  );
  assert.equal(
    labels.includes('Car plan'),
    true,
    JSON.stringify({
      labels,
      guestBefore: guestBefore.map((p) => [p.label, p.owner]),
      guestAfter: guest.map((p) => [p.label, p.owner]),
    }),
  );
  assert.equal(guest.some((p) => p.label === 'Home plan' || p.label === 'Car plan'), false);
});

test('guest session saved again after delete reaches the cloud and a full agency list stays at 80', async () => {
  {
    const s = srv({ cloud: { [ACCOUNT_A.id]: cl() } });
    let pending;
    let ls = await visit({}, s, null, 'sess', async (t, m) => {
      click(m, /Save/);
      await wait(200);
      pending = JSON.parse(t.w.sessionStorage.getItem('ith-my-insurance-pending-action-v1'));
    });
    ls = await visit(ls, s, ACCOUNT_A, 'dash', async (t) => {
      await t.w.__mi.signOutLocal();
      await wait(120);
    }, 1100);
    assert.equal(s.cloud[ACCOUNT_A.id].sessions.length, 1);
    s.cloud[ACCOUNT_A.id].sessions = [];
    ls = await visit(ls, s, null, 'sess', async (t, m) => {
      click(m, /Save/);
      await wait(200);
      pending = JSON.parse(t.w.sessionStorage.getItem('ith-my-insurance-pending-action-v1'));
    });
    s.user = ACCOUNT_A;
    s.ls = ls;
    const t = tab(ls, s);
    t.w.sessionStorage.setItem('ith-my-insurance-pending-action-v1', JSON.stringify(pending));
    t.mount('dash', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
    await wait(2500);
    assert.equal(s.cloud[ACCOUNT_A.id].sessions.length, 1);
    t.close();
  }
  {
    const s = srv({
      cloud: {
        [ACCOUNT_A.id]: cl({
          providers: Array.from({ length: 80 }, (_, i) => ({
            provider_slug: 'c' + i,
            provider_name: 'C' + i,
          })),
        }),
      },
    });
    let ls = await visit({}, s, null, 'save', async (t, m) => click(m, /Save/));
    ls = await visit(ls, s, ACCOUNT_A, 'dash', null, 1500);
    assert.equal(s.cloud[ACCOUNT_A.id].providers.length, 80);
    assert.equal(
      s.cloud[ACCOUNT_A.id].providers.some((p) => p.provider_slug === 'x-agency'),
      false,
    );
    assert.equal(
      Object.keys(ls).some((k) => k.includes('overflow') && ls[k].includes('x-agency')),
      true,
    );
  }
});

test('failed unsave keeps the agency', async () => {
  const s = srv({
    user: ACCOUNT_A,
    failRemove: true,
    cloud: { [ACCOUNT_A.id]: cl({ providers: [{ provider_slug: 'x-agency', provider_name: 'X Agency' }] }) },
  });
  const t = tab({}, s);
  const m = t.mount('save');
  await wait(400);
  click(m, /Saved|Unsave/);
  await wait(300);
  t.close();
  assert.equal(
    s.cloud[ACCOUNT_A.id].providers.some((p) => p.provider_slug === 'x-agency'),
    true,
  );
});

test('guest wallet notes append to the account cloud notes', async () => {
  const s = srv({
    cloud: {
      [ACCOUNT_A.id]: cl({
        wallet: {
          version: 1,
          updatedAt: '2026-12-01T00:00:00Z',
          plans: [],
          doctors: [],
          drugs: [],
          preferences: {},
          notes: 'A cloud notes',
          notesOwner: ACCOUNT_A.id,
        },
      }),
    },
  });
  const g = tab({}, s);
  g.mount('dash');
  await wait(200);
  g.w.__W.updateWalletNotes('guest note');
  const ls = g.ls();
  g.close();
  s.user = ACCOUNT_A;
  const t = tab(ls, s);
  t.mount('dash', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
  await wait(900);
  t.close();
  const notes = s.cloud[ACCOUNT_A.id].wallet?.notes || '';
  assert.equal(notes.includes('A cloud notes'), true);
  assert.equal(notes.includes('guest note'), true);
});

test('failed wallet clear keeps the notes', async () => {
  const s = srv({
    user: ACCOUNT_A,
    failWalletClear: true,
    cloud: {
      [ACCOUNT_A.id]: cl({
        wallet: {
          version: 1,
          updatedAt: 't',
          plans: [],
          doctors: [],
          drugs: [],
          preferences: {},
          notes: 'keep me',
        },
      }),
    },
  });
  const t = tab({}, s);
  t.mount('wallet');
  await wait(400);
  t.w.__W.updateWalletNotes('keep me');
  const btn = [...t.w.document.querySelectorAll('button')].find((b) => /Clear wallet/i.test(b.textContent));
  if (btn) btn.click();
  await wait(300);
  const notes = t.w.__W.loadResearchWallet().notes;
  t.close();
  assert.equal(notes.includes('keep me'), true);
  assert.equal(s.cloud[ACCOUNT_A.id].wallet?.notes, 'keep me');
});

async function realTab(s, pend, page = 'save', ad = 60) {
  await buildRealBundle();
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
  w.TextEncoder = TextEncoder;
  w.TextDecoder = TextDecoder;
  w.Headers = Headers;
  w.Response = Response;
  w.Request = Request;
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = {
    id: ACCOUNT_A.id,
    email: ACCOUNT_A.email,
    aud: 'authenticated',
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-01-01',
  };
  const sess = {
    access_token:
      b64({ alg: 'HS256', typ: 'JWT' }) +
      '.' +
      b64({ sub: ACCOUNT_A.id, exp, aud: 'authenticated' }) +
      '.' +
      Buffer.from('s').toString('base64url'),
    refresh_token: 'r',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    user,
  };
  w.document.cookie = 'sb-fakeproj-auth-token=base64-' + b64(sess) + '; path=/; secure';
  w.fetch = async () => {
    await wait(ad);
    return new Response(JSON.stringify(user), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  if (pend) w.sessionStorage.setItem('ith-my-insurance-pending-action-v1', JSON.stringify(pend));
  for (const [k, v] of Object.entries(s.ls || {})) w.localStorage.setItem(k, v);
  if (s.part) w.sessionStorage.setItem('ith-active-account-partition', ACCOUNT_A.id);
  w.__srv = s;
  w.eval(fs.readFileSync(realBundlePath, 'utf8'));
  const m = w.__mount(page, { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
  return { w, m };
}

test('prescription refocus keeps unsaved edits and retries a failed cloud load', async () => {
  const z = (n) => ({ ...med, id: n, name: n });
  const s = srv({
    user: ACCOUNT_A,
    fail: { getDrugBasketAction: 1 },
    cloud: {
      [ACCOUNT_A.id]: cl({
        basket: { id: 'b', user_id: ACCOUNT_A.id, name: 'rx', items: [z('MedOne'), z('MedTwo')] },
      }),
    },
  });
  const t = tab({}, s);
  const m = t.mount('rx');
  await wait(700);
  assert.match(m.el.textContent, /Retry|Could not load|synthetic failure/i);
  click(m, /Retry/);
  await wait(700);
  const names = () =>
    [...m.el.querySelectorAll('[aria-label^="Remove "]')].map((b) =>
      b.getAttribute('aria-label').slice(7),
    );
  assert.deepEqual(names(), ['MedOne', 'MedTwo']);
  m.el.querySelector('[aria-label="Remove MedTwo"]').click();
  await wait(60);
  t.w.dispatchEvent(new t.w.Event('focus'));
  await wait(400);
  assert.deepEqual(names(), ['MedOne']);
  t.close();
});

test('pending prescription save combines with the existing cloud list', async () => {
  const z = (n) => ({ ...med, id: n, name: n });
  const s = srv({
    user: ACCOUNT_A,
    cloud: {
      [ACCOUNT_A.id]: cl({
        basket: { id: 'b', user_id: ACCOUNT_A.id, name: 'rx', items: [z('CloudMed')] },
      }),
    },
  });
  const { w } = await realTab(
    s,
    {
      type: 'drug_basket',
      payload: {
        items: [{ name: 'GuestMed', strength: '500 mg', form: 'Tablet', dosage: '1 daily' }],
        basketName: 'x',
      },
    },
    'rx',
  );
  try {
    await wait(2500);
    const names = (s.cloud[ACCOUNT_A.id].basket.items || []).map((i) => i.name);
    assert.equal(names.includes('CloudMed'), true);
    assert.equal(names.includes('GuestMed'), true);
    const order = s.log.filter((x) => /rugBasket/.test(x));
    const getAt = order.findIndex((x) => x.startsWith('getDrugBasketAction'));
    const saveAt = order.findIndex((x) => x.startsWith('saveDrugBasketAction'));
    assert.equal(getAt >= 0 && saveAt > getAt, true);
  } finally {
    w.close();
  }
});

test('second device does not append old wallet notes', async () => {
  const wal = (n) => ({
    version: 1,
    updatedAt: '2026-12-01T00:00:00Z',
    plans: [],
    doctors: [],
    drugs: [],
    preferences: {},
    notes: n,
    notesOwner: ACCOUNT_A.id,
  });
  const s = srv({ user: ACCOUNT_A, cloud: { [ACCOUNT_A.id]: cl({ wallet: wal('v1') }) } });
  const d1 = tab({}, s);
  d1.mount('dash', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
  await wait(500);
  const d2 = tab({}, s);
  d2.mount('dash', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
  await wait(500);
  const ls2 = d2.ls();
  d2.close();
  d1.w.__W.updateWalletNotes('second version');
  const sync = [...d1.w.document.querySelectorAll('button')].find((b) => /Sync cloud/.test(b.textContent));
  if (sync) {
    sync.click();
    await wait(200);
  }
  d1.close();
  const d2b = tab(ls2, s);
  d2b.mount('dash', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
  await wait(700);
  const notes = s.cloud[ACCOUNT_A.id].wallet.notes;
  d2b.close();
  assert.equal(notes.includes('v1'), false);
  assert.equal(notes, 'second version');
});

test('sign-in on the dashboard does not duplicate a pending calculator save', async () => {
  const s = srv({ user: ACCOUNT_A, cloud: { [ACCOUNT_A.id]: cl() } });
  const { w } = await realTab(
    s,
    { type: 'calculator', payload: { calculatorId: 'aca_subsidy', title: 'Calc one', snapshot: {} } },
    'dash',
  );
  try {
    await wait(2200);
    w.dispatchEvent(new w.Event('focus'));
    await wait(250);
    w.dispatchEvent(new w.Event('focus'));
    await wait(250);
    const titles = s.cloud[ACCOUNT_A.id].calcs;
    assert.deepEqual(titles, ['Calc one']);
  } finally {
    w.close();
  }
});

test('real supabase pending saves of all four types then a later save and sign-out', async () => {
  const pending = {
    provider: { type: 'provider', payload: { providerSlug: 'pend-ag', providerName: 'P' } },
    calc: { type: 'calculator', payload: { calculatorId: 'aca_subsidy', title: 'PendCalc', snapshot: {} } },
    session: { type: 'research_session', payload: { title: 'PendSess', source: 'profile', resumeHref: '/p' } },
    basket: { type: 'drug_basket', payload: { items: [{ name: 'PendMed' }], basketName: 'x' } },
  };
  for (const [kind, p] of Object.entries(pending)) {
    const s = srv({
      user: ACCOUNT_A,
      cloud: { [ACCOUNT_A.id]: cl({ providers: [{ provider_slug: 'cloud-ag', provider_name: 'C' }] }) },
    });
    const { w, m } = await realTab(s, p, 'save');
    try {
      await wait(4000);
      assert.equal(w.__mi.loading, false);
      const c = s.cloud[ACCOUNT_A.id];
      if (kind === 'provider') assert.equal(c.providers.some((x) => x.provider_slug === 'pend-ag'), true);
      if (kind === 'calc') assert.equal(c.calcs.includes('PendCalc'), true);
      if (kind === 'session') assert.equal(c.sessions.some((x) => x.title === 'PendSess'), true);
      if (kind === 'basket') assert.equal((c.basket?.items || []).some((i) => i.name === 'PendMed'), true);
      assert.equal(Boolean(w.sessionStorage.getItem('ith-my-insurance-pending-action-v1')), false);
      const saveBtn = [...m.el.querySelectorAll('button')].find((x) => /Save/.test(x.textContent));
      saveBtn?.click();
      await wait(1500);
      assert.equal(c.providers.some((x) => x.provider_slug === 'x-agency'), true);
    } finally {
      w.close();
    }
  }

  const s = srv({ user: ACCOUNT_A, cloud: { [ACCOUNT_A.id]: cl() } });
  const { w, m } = await realTab(
    s,
    { type: 'provider', payload: { providerSlug: 'pend-ag', providerName: 'P' } },
    'dash',
  );
  try {
    await wait(4000);
    const signOut = [...m.el.querySelectorAll('button')].find((x) => /^\s*Sign out/.test(x.textContent));
    assert.equal(Boolean(signOut), true);
    signOut.click();
    await wait(2000);
    assert.equal(s.log.some((l) => l.startsWith('signOutAction')), true);
    assert.equal(s.user, null);
  } finally {
    w.close();
  }
});

test('failed wallet cloud save keeps unsynced notes', async () => {
  const s = srv({
    user: ACCOUNT_A,
    fail: { saveResearchWalletCloudAction: 3 },
    cloud: {
      [ACCOUNT_A.id]: cl({
        wallet: {
          version: 1,
          updatedAt: 't',
          plans: [{ id: 'c', planId: 'cloud-plan', planYear: 2026, name: 'Cloud', issuerName: 'I', xrayPath: '/c', savedAt: 't', source: 'x' }],
          doctors: [],
          drugs: [],
          preferences: {},
          notes: 'cloud notes',
        },
      }),
    },
  });
  const t = tab({}, s);
  t.mount('wallet');
  await wait(400);
  t.w.__W.updateWalletNotes('keep unsynced');
  const sync = [...t.w.document.querySelectorAll('button')].find((b) => /Sync cloud/.test(b.textContent));
  if (sync) sync.click();
  await wait(400);
  assert.equal(t.w.__W.loadResearchWallet().notes.includes('keep unsynced'), true);
  assert.equal(Boolean(t.w.__W.loadWalletUnsynced(ACCOUNT_A.id)), true);
  t.close();
});

test('save-plan on an unloaded wallet reads cloud and does not report success on failure', async () => {
  const s = srv({
    user: ACCOUNT_A,
    fail: { saveResearchWalletCloudAction: 1 },
    cloud: {
      [ACCOUNT_A.id]: cl({
        wallet: {
          version: 1,
          updatedAt: 't',
          plans: [{ id: 'c', planId: 'cloud-plan', planYear: 2026, name: 'Cloud', issuerName: 'I', xrayPath: '/c', savedAt: 't', source: 'x' }],
          doctors: [],
          drugs: [],
          preferences: {},
          notes: '',
        },
      }),
    },
  });
  const t = tab({}, s);
  const m = t.mount('plan');
  await wait(200);
  click(m, /Save plan to wallet/);
  await wait(400);
  const cloudPlans = s.cloud[ACCOUNT_A.id].wallet?.plans || [];
  assert.equal(cloudPlans.some((p) => p.planId === 'cloud-plan'), true);
  assert.equal(m.el.textContent.includes('Saved to wallet'), false);
  t.close();
});

test('slow first prescription load does not enable save until the cloud list is merged', async () => {
  const z = (n) => ({ ...med, id: n, name: n });
  const s = srv({
    user: ACCOUNT_A,
    delays: { getDrugBasketAction: 500 },
    cloud: {
      [ACCOUNT_A.id]: cl({
        basket: { id: 'b', user_id: ACCOUNT_A.id, name: 'rx', items: [z('CloudMed')] },
      }),
    },
  });
  const t = tab({}, s);
  const m = t.mount('rx');
  await wait(80);
  const saveBtn = [...m.el.querySelectorAll('button')].find((b) =>
    /Save to My Insurance|^\s*Save/.test(b.textContent),
  );
  assert.equal(saveBtn?.disabled !== false, true);
  await wait(900);
  assert.equal(m.el.textContent.includes('CloudMed'), true);
  t.close();
});

const wal = (n) => ({
  version: 1,
  updatedAt: '2026-12-01T00:00:00Z',
  plans: [],
  doctors: [],
  drugs: [],
  preferences: {},
  notes: n,
});
const DOC = (n) =>
  Array.from({ length: n }, (_, i) => ({
    id: 'd' + i,
    npi: String(1000000000 + i),
    name: 'C' + i,
    savedAt: '2025',
    owner: ACCOUNT_A.id,
  }));
const PL = (n) =>
  Array.from({ length: n }, (_, i) => ({
    id: 'p' + i,
    planId: 'P' + i,
    planYear: 2026,
    name: 'PN' + i,
    issuerName: 'I',
    xrayPath: '/x',
    savedAt: '2025',
    owner: ACCOUNT_A.id,
    source: 'x',
  }));
const RX = (n) =>
  Array.from({ length: n }, (_, i) => ({
    id: 'r' + i,
    rxcui: String(100 + i),
    name: 'R' + i,
    savedAt: '2025',
    owner: ACCOUNT_A.id,
  }));
const loc = (s, ls, x) => ({
  cloud: JSON.stringify(s.cloud[ACCOUNT_A.id].wallet ?? '').includes(x),
  device: Object.entries(ls)
    .filter(([, v]) => String(v).includes(x))
    .map(([k]) => k.replace(ACCOUNT_A.id, 'A')),
});

test('full-wallet guest claim parks doctor, drug, plan and keeps a parked note through a one-character edit', async () => {
  const s = srv({
    cloud: {
      [ACCOUNT_A.id]: cl({
        wallet: {
          ...wal('A'.repeat(1995)),
          notesOwner: ACCOUNT_A.id,
          doctors: DOC(20),
          plans: PL(40),
          drugs: RX(30),
        },
      }),
    },
  });
  let ls = await visit({}, s, null, 'dash', async (t) => {
    const x = t.w.__W;
    x.upsertWalletDoctor({ npi: '9999999999', name: 'GuestDoc' });
    x.upsertWalletDrug({ rxcui: '9999', name: 'GuestDrug' });
    x.upsertWalletPlan({ planId: 'GP', planYear: 2026, name: 'GuestPlan', source: 'x' });
    x.updateWalletNotes('GUESTNOTE important');
  });
  ls = await visit(ls, s, ACCOUNT_A, 'save', null, 1200);
  ls = await visit(ls, s, ACCOUNT_A, 'dash', null, 1200);
  for (const name of ['GuestDoc', 'GuestDrug', 'GuestPlan']) {
    assert.equal(loc(s, ls, name).cloud, false, name + ' cloud');
    assert.equal(
      loc(s, ls, name).device.some((k) => k.includes('overflow')),
      true,
      name + ' ' + JSON.stringify(loc(s, ls, name).device),
    );
    assert.equal((ls['ith:research-wallet:v1'] || '').includes(name), false, name + ' guest');
  }
  assert.equal(loc(s, ls, 'GUESTNOTE important').device.some((k) => k.includes('overflow')), true);

  ls = await visit(ls, s, ACCOUNT_A, 'dash', async (t) => {
    const n = t.w.__W.loadResearchWallet().notes;
    t.w.__W.updateWalletNotes(n.slice(0, -1) + 'B');
    const sync = [...t.w.document.querySelectorAll('button')].find((b) => /Sync cloud/.test(b.textContent));
    if (sync) sync.click();
    await wait(400);
  }, 900);
  assert.equal(loc(s, ls, 'GUESTNOTE important').device.some((k) => k.includes('overflow')), true);

  ls = await visit(ls, s, ACCOUNT_A, 'dash', async (t) => {
    const n = t.w.__W.loadResearchWallet().notes;
    t.w.__W.updateWalletNotes(n.slice(200));
    const sync = [...t.w.document.querySelectorAll('button')].find((b) => /Sync cloud/.test(b.textContent));
    if (sync) sync.click();
    await wait(400);
  }, 900);
  assert.equal(JSON.stringify(s.cloud[ACCOUNT_A.id].wallet.notes).includes('important'), true);
});

test('Save research to wallet reports full at cap and stale local Save plan uses the cloud copy', async () => {
  {
    const s = srv({
      cloud: {
        [ACCOUNT_A.id]: cl({
          wallet: { ...wal('n'), notesOwner: ACCOUNT_A.id, doctors: DOC(20) },
        }),
      },
    });
    const t = tab({}, s);
    s.user = ACCOUNT_A;
    const m = t.mount('wsess', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
    await wait(900);
    click(m, /Save|wallet/i);
    await wait(500);
    assert.match(m.el.textContent, /wallet is full/i);
    assert.equal(/Saved to wallet/.test(m.el.textContent), false);
    assert.equal(JSON.stringify(s.cloud[ACCOUNT_A.id].wallet).includes('SessDoc'), false);
    t.close();
  }
  {
    const s = srv({
      cloud: {
        [ACCOUNT_A.id]: cl({
          wallet: { ...wal('n'), notesOwner: ACCOUNT_A.id, plans: PL(40) },
        }),
      },
    });
    let ls = await visit({}, s, ACCOUNT_A, 'dash', null, 900);
    s.cloud[ACCOUNT_A.id].wallet.plans = s.cloud[ACCOUNT_A.id].wallet.plans.slice(1);
    const t = tab(ls, s);
    s.user = ACCOUNT_A;
    const m = t.mount('wbtn', { userId: ACCOUNT_A.id, savedProviders: [], email: ACCOUNT_A.email });
    await wait(900);
    click(m, /Save|wallet/i);
    await wait(500);
    assert.match(m.el.textContent, /Saved to wallet/i);
    t.close();
    assert.equal(JSON.stringify(s.cloud[ACCOUNT_A.id].wallet).includes('NewPlan'), true);
    assert.equal(s.cloud[ACCOUNT_A.id].wallet.plans.length, 40);
  }
});

test('guest coverage plans at 24/25 and 25/25 park leftovers and refill after a delete', async () => {
  {
    const s = srv({ cloud: { [ACCOUNT_A.id]: cl() } });
    let ls = await visit({}, s, ACCOUNT_A, 'dash', async (t) => {
      for (let i = 0; i < 24; i += 1) t.w.__ST.createPlan({ label: 'Acc ' + i, notes: 'x' });
      await t.w.__mi.signOutLocal();
      await wait(120);
    }, 700);
    ls = await visit(ls, s, null, 'dash', async (t) => {
      for (const l of ['G one', 'G two', 'G three']) {
        t.w.__ST.createPlan({
          label: l,
          notes: 'gnote ' + l,
          protectFocus: ['health'],
          location: { zip: '33101', state: 'FL' },
        });
      }
    });
    ls = await visit(ls, s, ACCOUNT_A, 'dash', null, 1200);
    const keysFor = (x) =>
      Object.entries(ls)
        .filter(([, v]) => String(v).includes(x))
        .map(([k]) => k.replace(ACCOUNT_A.id, 'A'));
    assert.equal(keysFor('gnote G one').length > 0, true);
    assert.equal(keysFor('gnote G two').length > 0, true);
    assert.equal(keysFor('gnote G three').length > 0, true);
    assert.equal(keysFor('Acc 0').some((k) => k.includes('acct:A')), true);
    assert.equal(keysFor('Acc 23').some((k) => k.includes('acct:A')), true);
    assert.equal(keysFor('gnote G one').some((k) => k === 'ith:my-insurance:v1'), false);
    ls = await visit(ls, s, ACCOUNT_A, 'dash', async (t) => {
      const acc = t.w.__ST.loadState().plans.find((p) => p.label === 'Acc 0');
      if (acc) t.w.__ST.deletePlan(acc.id);
    }, 900);
    ls = await visit(ls, s, ACCOUNT_A, 'dash', null, 900);
    const after = JSON.parse(ls['ith:my-insurance:v1::acct:' + ACCOUNT_A.id] || '{"plans":[]}').plans;
    assert.equal(after.some((p) => String(p.notes || '').includes('gnote')), true);
  }
  {
    const s = srv({ cloud: { [ACCOUNT_A.id]: cl() } });
    let ls = await visit({}, s, ACCOUNT_A, 'dash', async (t) => {
      for (let i = 0; i < 25; i += 1) t.w.__ST.createPlan({ label: 'Full ' + i, notes: 'f' });
      await t.w.__mi.signOutLocal();
      await wait(120);
    }, 700);
    ls = await visit(ls, s, null, 'dash', async (t) => {
      t.w.__ST.createPlan({
        label: 'G overflow',
        notes: 'gnote overflow',
        protectFocus: ['home'],
        location: { zip: '33101' },
      });
    });
    ls = await visit(ls, s, ACCOUNT_A, 'dash', null, 1200);
    const overflow = ls['ith-account-overflow-v1::acct:' + ACCOUNT_A.id] || '';
    assert.equal(overflow.includes('gnote overflow'), true);
    assert.equal((ls['ith:my-insurance:v1'] || '').includes('gnote overflow'), false);
  }
});

test('dashboard prescription delete then navigate does not restore the removed drug', async () => {
  const z = (n) => ({ ...med, id: n, name: n });
  const s = srv({
    user: ACCOUNT_A,
    cloud: {
      [ACCOUNT_A.id]: cl({
        basket: { id: 'b', user_id: ACCOUNT_A.id, name: 'rx', items: [z('MedOne'), z('MedTwo')] },
      }),
    },
  });
  const t = tab({}, s);
  let m = t.mount('dash', {
    userId: ACCOUNT_A.id,
    savedProviders: [],
    drugBasket: s.cloud[ACCOUNT_A.id].basket,
    email: ACCOUNT_A.email,
  });
  await wait(1200);
  const row = [...m.el.querySelectorAll('li,div,tr')]
    .filter((e) => /MedTwo/.test(e.textContent) && e.querySelector('button'))
    .sort((a, b) => a.textContent.length - b.textContent.length)[0];
  const btn = row && [...row.querySelectorAll('button')].at(-1);
  btn?.click();
  await wait(500);
  assert.equal(
    (s.cloud[ACCOUNT_A.id].basket?.items || []).map((i) => i.name).join('|'),
    'MedOne',
  );
  m.unmount();
  m = t.mount('rx');
  await wait(800);
  const names = [...m.el.querySelectorAll('[aria-label^="Remove "]')].map((b) =>
    b.getAttribute('aria-label').slice(7),
  );
  assert.equal(names.map((n) => `${n}`).join('|'), 'MedOne');
  const save = [...m.el.querySelectorAll('button')].find((b) =>
    /Save to My Insurance|^\s*Save/.test(b.textContent),
  );
  save?.click();
  await wait(500);
  assert.equal(
    (s.cloud[ACCOUNT_A.id].basket?.items || []).map((i) => `${i.name}`).join('|'),
    'MedOne',
  );
  t.close();
});

test('dashboard prescription list stays fresh after a cloud delete then client navigation', async () => {
  const z = (n) => ({ ...med, id: n, name: n });
  const s = srv({
    user: ACCOUNT_A,
    cloud: {
      [ACCOUNT_A.id]: cl({
        basket: { id: 'b', user_id: ACCOUNT_A.id, name: 'rx', items: [z('MedOne'), z('MedTwo')] },
      }),
    },
  });
  const t = tab({}, s);
  let m = t.mount('dash', {
    userId: ACCOUNT_A.id,
    savedProviders: [],
    drugBasket: s.cloud[ACCOUNT_A.id].basket,
    email: ACCOUNT_A.email,
  });
  await wait(1200);
  s.cloud[ACCOUNT_A.id].basket = {
    id: 'b',
    user_id: ACCOUNT_A.id,
    name: 'rx',
    items: [z('MedOne')],
  };
  m.unmount();
  m = t.mount('rx');
  await wait(800);
  const names = [...m.el.querySelectorAll('[aria-label^="Remove "]')].map((b) =>
    b.getAttribute('aria-label').slice(7),
  );
  assert.equal(names.map((n) => `${n}`).join('|'), 'MedOne');
  t.close();
});

test('pending session is stored once when the tab already has the account', async () => {
  const s = srv({ cloud: { [ACCOUNT_A.id]: cl() } });
  let pending;
  const ls = await visit({}, s, null, 'sess', async (t, m) => {
    click(m, /Save/);
    await wait(200);
    pending = JSON.parse(t.w.sessionStorage.getItem('ith-my-insurance-pending-action-v1'));
  });
  s.user = ACCOUNT_A;
  s.ls = ls;
  s.part = 1;
  const { w } = await realTab(s, pending, 'dash');
  await wait(1700);
  for (let i = 0; i < 2; i++) {
    w.dispatchEvent(new w.Event('focus'));
    await wait(500);
  }
  assert.equal(s.cloud[ACCOUNT_A.id].sessions.length, 1);
  w.close();
});
