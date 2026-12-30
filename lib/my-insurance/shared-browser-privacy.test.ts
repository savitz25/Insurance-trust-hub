import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyServerAccountPlanRelease,
  handleInsuranceAuthIdentity,
} from './account-tab';
import { ACCOUNT_PLAN_RELEASE_COOKIE } from './account-plan-release-cookie';
import {
  ACTIVE_PARTITION_KEY,
  ACCOUNT_OVERFLOW_KEY,
  CLASS_G_STORAGE_KEYS,
  HIDDEN_UNKNOWN_OWNER_KEY,
  PARTITION_MIGRATED_KEY,
  activeAccountPartition,
  clearAccountPartition,
  migrateClassGDeviceData,
  readPartitionedItem,
  storageKeyFor,
  writePartitionedItem,
  type DeviceStorage,
} from './device-partition';
import { loadAccountOverflow, pushAccountOverflow } from './account-overflow';
import {
  markImportAttemptCompleted,
  importAttemptCompleted,
} from './guest-import-plan';
import { filterGuestRowsForAccountUpload } from './local-merge';
import {
  collectLocalProvidersForMerge,
  importCloudProvidersIntoLocal,
} from './auth-continuity';
import { getBaseGuestSavedProviders, getGuestSavedProviders, saveGuestProvider } from './guest-storage';
import { providerBlockedByUnsave } from './guest-import-plan';
import {
  appendGuestWalletNotes,
  appendGuestWalletNotesWithOverflow,
  claimImportedGuestWallet,
  clearResearchWalletLocal,
  clearWalletUnsynced,
  clearWalletUnsyncedIncluded,
  collectGuestWalletForAccount,
  finalizeWalletGuestClaim,
  fitGuestWalletIntoAccount,
  guestWalletForAccountUpload,
  joinWalletNotesUncut,
  loadResearchWallet,
  loadWalletUnsynced,
  MAX_DOCTORS,
  MAX_NOTES,
  MAX_PLANS,
  mergeSignedInWalletFromGuest,
  removeWalletDoctor,
  saveResearchWallet,
  snapshotWalletUnsynced,
  stripClaimedGuestWallet,
  updateWalletNotes,
  updateWalletPreferences,
  upsertWalletDoctor,
  upsertWalletDrug,
  upsertWalletPlan,
  WALLET_FULL_MESSAGE,
  explorerSessionCannotFit,
  saveExplorerSessionToWallet,
  walletPlanWouldExceedCap,
} from './research-wallet';
import {
  addToolSnapshot,
  calculatorImportFingerprint,
  claimImportedGuestStore,
  createPlan,
  deletePlan,
  guestCalculatorSnapshotsForMerge,
  loadState,
  MAX_SAVED_PROVIDERS,
  removeSavedProvider,
  removeToolSnapshot,
  saveState,
  upsertSavedProvider,
} from './storage';
import { claimImportedGuestData } from './guest-claim';
import { MY_INSURANCE_STORE_KEY } from './constants';
import {
  loadBasketFromStorage,
  PRESCRIPTION_BASKET_STORAGE_KEY,
  saveBasketToStorage,
} from '@/lib/tools/prescription-basket';
import { guestSessionsForMerge } from './session-storage';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';

function memoryStorage(map = new Map<string, string>()): DeviceStorage & {
  map: Map<string, string>;
  key(index: number): string | null;
  length: number;
} {
  const store = {
    map,
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    get length() {
      return map.size;
    },
  };
  return store;
}

function installBrowser() {
  const local = new Map<string, string>();
  const tabs = new Map<string, Map<string, string>>();
  const cookies = new Map<string, string>();
  const localStore = memoryStorage(local);
  const makeSession = (mem: Map<string, string>) => memoryStorage(mem);
  const browser = {
    local,
    cookies,
    cookieHeader() {
      return Array.from(cookies)
        .map(([key, value]) => `${key}=${value}`)
        .join('; ');
    },
    use(name: string) {
      if (!tabs.has(name)) tabs.set(name, new Map());
      Object.defineProperty(globalThis, 'localStorage', {
        value: localStore,
        configurable: true,
      });
      Object.defineProperty(globalThis, 'sessionStorage', {
        value: makeSession(tabs.get(name)!),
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
      Object.defineProperty(globalThis, 'document', {
        value: {
          get cookie() {
            return browser.cookieHeader();
          },
          set cookie(raw: string) {
            const [pair] = String(raw).split(';');
            const eq = pair.indexOf('=');
            const key = pair.slice(0, eq).trim();
            if (/Max-Age=0/i.test(raw)) cookies.delete(key);
            else cookies.set(key, pair.slice(eq + 1).trim());
          },
        },
        configurable: true,
      });
    },
  };
  browser.use('t1');
  return browser;
}

test('sign-out hides account data and keeps guest data', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  saveGuestProvider('guest-agency', 'Guest Agency');
  const guestBefore = getGuestSavedProviders().map((row) => row.providerSlug);
  assert.deepEqual(guestBefore, ['guest-agency']);

  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveGuestProvider('a-agency', 'A Agency');
  assert.equal(
    getGuestSavedProviders().some((row) => row.providerSlug === 'a-agency'),
    true,
  );
  assert.ok(localStorage.getItem(storageKeyFor('ith-my-insurance-saved-providers-v1', ACCOUNT_A)));

  handleInsuranceAuthIdentity(null);
  const guestAfter = getGuestSavedProviders().map((row) => row.providerSlug);
  assert.deepEqual(guestAfter, ['guest-agency']);
  assert.equal(
    getGuestSavedProviders().some((row) => row.providerSlug === 'a-agency'),
    false,
  );
  assert.ok(localStorage.getItem(storageKeyFor('ith-my-insurance-saved-providers-v1', ACCOUNT_A)));
  assert.equal(activeAccountPartition(), null);
});

test('account switch A to B shows none of A and uploads none of A', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveGuestProvider('a-only', 'A Only');
  writePartitionedItem(
    MY_INSURANCE_STORE_KEY,
    JSON.stringify({
      version: 2,
      activePlanId: 'plan-a',
      plans: [{ id: 'plan-a', label: 'A', protectFocus: [], status: 'active', createdAt: 't', updatedAt: 't', savedProviderIds: [] }],
      savedProviders: [
        {
          id: 'sp-a',
          providerSlug: 'a-only',
          providerName: 'A Only',
          profilePath: '/providers/a-only',
          savedAt: 't',
          status: 'researching',
          owner: ACCOUNT_A,
        },
      ],
      owner: ACCOUNT_A,
    }),
  );
  importCloudProvidersIntoLocal([{ provider_slug: 'cloud-a', provider_name: 'Cloud A' }]);
  const aKey = storageKeyFor('ith-my-insurance-saved-providers-v1', ACCOUNT_A);
  assert.equal((localStorage.getItem(aKey) || '').includes('a-only'), true);

  handleInsuranceAuthIdentity(ACCOUNT_B);
  assert.equal(
    getGuestSavedProviders().some((row) => row.providerSlug === 'a-only'),
    false,
  );
  assert.equal((readPartitionedItem(MY_INSURANCE_STORE_KEY) || '').includes('A Only'), false);
  const upload = collectLocalProvidersForMerge();
  assert.equal(upload.some((row) => row.providerSlug === 'a-only'), false);
  assert.equal(upload.some((row) => row.providerSlug === 'cloud-a'), false);
  const filtered = filterGuestRowsForAccountUpload(
    [
      { providerSlug: 'a-only', providerName: 'A Only', owner: ACCOUNT_A },
      { providerSlug: 'guest', providerName: 'Guest', owner: 'guest' },
    ],
    ACCOUNT_B,
  );
  assert.deepEqual(
    filtered.map((row) => row.providerSlug),
    ['guest'],
  );
});

test('delete clears only that account partition', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  saveGuestProvider('guest-keep', 'Guest Keep');
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveGuestProvider('a-delete', 'A Delete');
  handleInsuranceAuthIdentity(ACCOUNT_B);
  saveGuestProvider('b-keep', 'B Keep');

  clearAccountPartition(localStorage, ACCOUNT_A, CLASS_G_STORAGE_KEYS);
  assert.equal(localStorage.getItem(storageKeyFor('ith-my-insurance-saved-providers-v1', ACCOUNT_A)), null);
  assert.ok(localStorage.getItem(storageKeyFor('ith-my-insurance-saved-providers-v1', ACCOUNT_B)));
  handleInsuranceAuthIdentity(null);
  assert.equal(
    getBaseGuestSavedProviders().some((row) => row.providerSlug === 'guest-keep'),
    true,
  );
  handleInsuranceAuthIdentity(ACCOUNT_B);
  assert.equal(
    getGuestSavedProviders().some((row) => row.providerSlug === 'b-keep'),
    true,
  );
});

test('migrate splits owned rows, keeps guest, hides unknown-owner account evidence', () => {
  const storage = memoryStorage();
  storage.setItem(
    'ith-my-insurance-saved-providers-v1',
    JSON.stringify([
      { providerSlug: 'guest-row', providerName: 'Guest', owner: 'guest' },
      { providerSlug: 'owned-a', providerName: 'Owned A', owner: ACCOUNT_A },
      { providerSlug: 'cloud-orphan', providerName: 'Orphan', cloudId: ACCOUNT_B },
    ]),
  );
  migrateClassGDeviceData(storage);
  const guest = JSON.parse(storage.getItem('ith-my-insurance-saved-providers-v1') || '[]') as Array<{
    providerSlug: string;
  }>;
  assert.deepEqual(
    guest.map((row) => row.providerSlug),
    ['guest-row'],
  );
  const owned = JSON.parse(
    storage.getItem(storageKeyFor('ith-my-insurance-saved-providers-v1', ACCOUNT_A)) || '[]',
  ) as Array<{ providerSlug: string }>;
  assert.deepEqual(
    owned.map((row) => row.providerSlug),
    ['owned-a'],
  );
  const hidden = JSON.parse(storage.getItem(HIDDEN_UNKNOWN_OWNER_KEY) || '{}') as {
    'ith-my-insurance-saved-providers-v1'?: Array<{ providerSlug: string }>;
  };
  assert.equal(
    hidden['ith-my-insurance-saved-providers-v1']?.some((row) => row.providerSlug === 'cloud-orphan'),
    true,
  );
  assert.equal(storage.getItem(PARTITION_MIGRATED_KEY), '1');
});

test('release cookie hides the account partition in the other tab', () => {
  const browser = installBrowser();
  browser.use('t1');
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveGuestProvider('a-tab', 'A Tab');
  document.cookie = `${ACCOUNT_PLAN_RELEASE_COOKIE}=1`;
  browser.use('t2');
  assert.equal(
    applyServerAccountPlanRelease(document.cookie, () => {
      document.cookie = `${ACCOUNT_PLAN_RELEASE_COOKIE}=; Path=/; Max-Age=0`;
    }),
    true,
  );
  handleInsuranceAuthIdentity(null);
  assert.equal(activeAccountPartition(), null);
  assert.equal(
    getGuestSavedProviders().some((row) => row.providerSlug === 'a-tab'),
    false,
  );
  browser.use('t1');
  assert.equal(
    applyServerAccountPlanRelease(document.cookie, () => {
      document.cookie = `${ACCOUNT_PLAN_RELEASE_COOKIE}=; Path=/; Max-Age=0`;
    }),
    false,
  );
  handleInsuranceAuthIdentity(null);
  assert.equal(sessionStorage.getItem(ACTIVE_PARTITION_KEY), null);
});

test('email is rejected as a partition id', () => {
  assert.throws(() => storageKeyFor('ith:my-insurance:v1', 'person@example.com'));
  handleInsuranceAuthIdentity('person@example.com');
  assert.equal(activeAccountPartition(), null);
});

test('cloud import lands in the account partition, not the guest base', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  const guestBaseBefore = localStorage.getItem('ith-my-insurance-saved-providers-v1');
  handleInsuranceAuthIdentity(ACCOUNT_A);
  importCloudProvidersIntoLocal([{ provider_slug: 'cloud-only', provider_name: 'Cloud Only' }]);
  assert.equal(localStorage.getItem('ith-my-insurance-saved-providers-v1'), guestBaseBefore);
  const accountCopy = localStorage.getItem(storageKeyFor('ith-my-insurance-saved-providers-v1', ACCOUNT_A)) || '';
  assert.equal(accountCopy.includes('cloud-only'), true);
});

test('wallet merge after identity stays off the guest key', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  saveResearchWallet({
    version: 1,
    updatedAt: 't',
    plans: [],
    doctors: [],
    drugs: [{ id: 'g1', rxcui: '111', name: 'GuestRx', savedAt: 't' }],
    preferences: {},
    notes: 'guest-note',
  });
  const guestWallet = localStorage.getItem('ith:research-wallet:v1');
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveResearchWallet({
    version: 1,
    updatedAt: 't',
    plans: [],
    doctors: [],
    drugs: [{ id: 'a1', rxcui: '222', name: 'AccountRx', savedAt: 't' }],
    preferences: {},
    notes: 'account-note',
  });
  handleInsuranceAuthIdentity(null);
  assert.equal(localStorage.getItem('ith:research-wallet:v1'), guestWallet);
  assert.equal(loadResearchWallet().notes, 'guest-note');
  handleInsuranceAuthIdentity(ACCOUNT_A);
  assert.equal(loadResearchWallet().notes, 'account-note');
});

test('prescription basket is partitioned and reset off the shared key', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveBasketToStorage([
    {
      id: 'm1',
      name: 'Metformin',
      strength: '500 mg',
      form: 'Tablet',
      dosage: '1 daily',
      createdAt: 't',
      updatedAt: 't',
    },
  ]);
  assert.equal(
    (localStorage.getItem(storageKeyFor(PRESCRIPTION_BASKET_STORAGE_KEY, ACCOUNT_A)) || '').includes(
      'Metformin',
    ),
    true,
  );
  assert.equal(localStorage.getItem(PRESCRIPTION_BASKET_STORAGE_KEY), null);
  handleInsuranceAuthIdentity(null);
  assert.equal(
    loadBasketFromStorage().some((item) => item.name === 'Metformin'),
    false,
  );
  handleInsuranceAuthIdentity(ACCOUNT_B);
  assert.equal(
    loadBasketFromStorage().some((item) => item.name === 'Metformin'),
    false,
  );
});

test('saveState and saveResearchWallet reject a stale account instead of relabeling', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  const saved = saveState({
    version: 2,
    activePlanId: null,
    plans: [],
    savedProviders: [],
    owner: ACCOUNT_A,
  });
  assert.equal(saved.ok, true);
  handleInsuranceAuthIdentity(ACCOUNT_B);
  const rejected = saveState({
    version: 2,
    activePlanId: null,
    plans: [],
    savedProviders: [],
    owner: ACCOUNT_A,
  });
  assert.equal(rejected.ok, false);
  const walletRejected = saveResearchWallet({
    version: 1,
    updatedAt: 't',
    plans: [],
    doctors: [],
    drugs: [{ id: 'a1', rxcui: '1', name: 'A-private', savedAt: 't' }],
    preferences: {},
    notes: 'a-private',
    owner: ACCOUNT_A,
  });
  assert.equal(walletRejected.ok, false);
  assert.equal((readPartitionedItem('ith:research-wallet:v1') || '').includes('a-private'), false);
});

test('unlabelled older device data stays on the device and is never uploaded', () => {
  installBrowser();
  localStorage.setItem(
    'ith-my-insurance-saved-providers-v1',
    JSON.stringify([{ providerSlug: 'live-unlabelled', providerName: 'Live', savedAt: 't' }]),
  );
  localStorage.setItem(
    'ith-research-sessions-v1',
    JSON.stringify([
      {
        id: 's1',
        title: 'Old session',
        source: 'profile',
        resumeHref: '/old',
        created_at: 't',
        updated_at: 't',
      },
    ]),
  );
  handleInsuranceAuthIdentity(ACCOUNT_B);
  const upload = collectLocalProvidersForMerge();
  assert.equal(
    upload.some((row) => row.providerSlug === 'live-unlabelled'),
    false,
  );
  assert.equal(
    guestSessionsForMerge().some((row) => row.resumeHref === '/old'),
    false,
  );
  handleInsuranceAuthIdentity(null);
  saveGuestProvider('new-guest', 'New Guest');
  assert.equal(
    getGuestSavedProviders().some((row) => row.owner === 'guest' && row.providerSlug === 'new-guest'),
    true,
  );
  handleInsuranceAuthIdentity(ACCOUNT_B);
  const guestUpload = collectLocalProvidersForMerge();
  assert.equal(
    guestUpload.some((row) => row.providerSlug === 'new-guest'),
    true,
  );
  assert.equal(
    guestUpload.some((row) => row.providerSlug === 'live-unlabelled'),
    false,
  );
});

test('collectLocalProvidersForMerge keeps the owner label', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveGuestProvider('kept-owner', 'Kept');
  const rows = collectLocalProvidersForMerge();
  const kept = rows.find((row) => row.providerSlug === 'kept-owner');
  assert.equal(kept?.owner, ACCOUNT_A);
});

test('delete also clears the prescription partition', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveBasketToStorage([
    {
      id: 'm1',
      name: 'Metformin',
      strength: '500 mg',
      form: 'Tablet',
      dosage: '1 daily',
      createdAt: 't',
      updatedAt: 't',
    },
  ]);
  clearAccountPartition(localStorage, ACCOUNT_A);
  assert.equal(localStorage.getItem(storageKeyFor(PRESCRIPTION_BASKET_STORAGE_KEY, ACCOUNT_A)), null);
});

test('CLASS_G includes the prescription basket key', () => {
  assert.equal(
    (CLASS_G_STORAGE_KEYS as readonly string[]).includes(PRESCRIPTION_BASKET_STORAGE_KEY),
    true,
  );
});

test('saving while signed out does not relabel older unlabelled rows', () => {
  installBrowser();
  localStorage.setItem(
    MY_INSURANCE_STORE_KEY,
    JSON.stringify({
      version: 2,
      activePlanId: 'plan-1',
      plans: [
        {
          id: 'plan-1',
          label: 'Old',
          protectFocus: [],
          status: 'active',
          createdAt: 't',
          updatedAt: 't',
          savedProviderIds: ['sp-old'],
          toolSnapshots: [
            {
              id: 'snap-old',
              toolId: 'aca_subsidy',
              title: 'A calc',
              summary: 's',
              href: '/x',
              capturedAt: 't',
            },
          ],
        },
      ],
      savedProviders: [
        {
          id: 'sp-old',
          planId: 'plan-1',
          providerSlug: 'a-private',
          providerName: 'A',
          profilePath: '/providers/a-private',
          status: 'researching',
          savedAt: 't',
          updatedAt: 't',
        },
      ],
    }),
  );
  handleInsuranceAuthIdentity(null);
  upsertSavedProvider({
    providerSlug: 'x-agency',
    providerName: 'X Agency',
    status: 'researching',
  });
  addToolSnapshot({
    toolId: 'cost_estimator',
    title: 'New calc',
    summary: 's',
    href: '/y',
  });
  const raw = JSON.parse(localStorage.getItem(MY_INSURANCE_STORE_KEY) || '{}') as {
    savedProviders: Array<{ providerSlug: string; owner?: string }>;
    plans: Array<{ toolSnapshots?: Array<{ title: string; owner?: string }> }>;
  };
  const oldAgency = raw.savedProviders.find((p) => p.providerSlug === 'a-private');
  const newAgency = raw.savedProviders.find((p) => p.providerSlug === 'x-agency');
  const oldSnap = raw.plans.flatMap((p) => p.toolSnapshots ?? []).find((s) => s.title === 'A calc');
  const newSnap = raw.plans.flatMap((p) => p.toolSnapshots ?? []).find((s) => s.title === 'New calc');
  assert.equal(oldAgency?.owner, undefined);
  assert.equal(newAgency?.owner, 'guest');
  assert.equal(oldSnap?.owner, undefined);
  assert.equal(newSnap?.owner, 'guest');
  handleInsuranceAuthIdentity(ACCOUNT_B);
  const upload = collectLocalProvidersForMerge();
  assert.equal(upload.some((row) => row.providerSlug === 'a-private'), false);
  assert.equal(upload.some((row) => row.providerSlug === 'x-agency'), true);
  assert.equal(
    guestCalculatorSnapshotsForMerge().some((row) => row.title === 'A calc'),
    false,
  );
  assert.equal(
    guestCalculatorSnapshotsForMerge().some((row) => row.title === 'New calc'),
    true,
  );
});

test('wallet labels each item and notes separately', () => {
  installBrowser();
  localStorage.setItem(
    'ith:research-wallet:v1',
    JSON.stringify({
      version: 1,
      updatedAt: 't',
      plans: [],
      doctors: [{ id: 'd', npi: '1234567890', name: 'Dr Private', savedAt: 't' }],
      drugs: [],
      preferences: {},
      notes: 'A notes',
    }),
  );
  handleInsuranceAuthIdentity(null);
  updateWalletPreferences({ zip: '33101' });
  const afterPrefs = JSON.parse(localStorage.getItem('ith:research-wallet:v1') || '{}') as {
    doctors: Array<{ owner?: string }>;
    notesOwner?: string;
    notes: string;
  };
  assert.equal(afterPrefs.doctors[0]?.owner, undefined);
  assert.equal(afterPrefs.notesOwner, undefined);
  assert.equal(afterPrefs.notes, 'A notes');
  upsertWalletDoctor({ npi: '1234567891', name: 'Dr Guest' });
  updateWalletNotes('G notes');
  handleInsuranceAuthIdentity(ACCOUNT_B);
  const guest = guestWalletForAccountUpload(ACCOUNT_B);
  assert.equal(guest?.doctors.some((d) => d.name === 'Dr Private'), false);
  assert.equal(guest?.doctors.some((d) => d.name === 'Dr Guest'), true);
  assert.equal(guest?.notes, '');
  handleInsuranceAuthIdentity(null);
  saveResearchWallet({
    version: 1,
    updatedAt: 't',
    plans: [],
    doctors: [],
    drugs: [],
    preferences: {},
    notes: '',
  });
  updateWalletNotes('brand new notes');
  handleInsuranceAuthIdentity(ACCOUNT_B);
  const created = guestWalletForAccountUpload(ACCOUNT_B);
  assert.equal(created?.notes, 'brand new notes');
});

test('opening a prescription list signed out does not relabel older rows', () => {
  installBrowser();
  localStorage.setItem(
    PRESCRIPTION_BASKET_STORAGE_KEY,
    JSON.stringify([
      {
        id: 'm1',
        name: 'Zzqmed',
        strength: '500 mg',
        form: 'Tablet',
        dosage: '1 daily',
        createdAt: 't',
        updatedAt: 't',
      },
    ]),
  );
  handleInsuranceAuthIdentity(null);
  const loaded = loadBasketFromStorage();
  saveBasketToStorage(loaded);
  const raw = localStorage.getItem(PRESCRIPTION_BASKET_STORAGE_KEY) || '';
  assert.equal(raw.includes('"owner":"guest"'), false);
  assert.equal(loadBasketFromStorage()[0]?.owner, undefined);
});

test('guest data imported into A is claimed so B cannot import it', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  upsertSavedProvider({
    providerSlug: 'x-agency',
    providerName: 'X Agency',
    status: 'researching',
  });
  upsertWalletDoctor({ npi: '1234567890', name: 'Dr Private' });
  updateWalletNotes('G notes');
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestData(ACCOUNT_A);
  finalizeWalletGuestClaim(ACCOUNT_A, { plans: [], doctors: [], drugs: [], notes: '' });
  assert.equal(
    (localStorage.getItem('ith-my-insurance-saved-providers-v1') || '').includes('x-agency'),
    false,
  );
  assert.equal(
    (localStorage.getItem(storageKeyFor('ith-my-insurance-saved-providers-v1', ACCOUNT_A)) || '').includes(
      'x-agency',
    ),
    true,
  );
  handleInsuranceAuthIdentity(ACCOUNT_B);
  const upload = collectLocalProvidersForMerge();
  assert.equal(upload.some((row) => row.providerSlug === 'x-agency'), false);
  assert.equal(guestWalletForAccountUpload(ACCOUNT_B), null);
});

test('claim writes the account copy before removing guest rows and keeps leftovers labelled', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  const guestProviders = [];
  for (let i = 0; i < 60; i += 1) {
    guestProviders.push({
      providerSlug: `g-${i}`,
      providerName: `G ${i}`,
      savedAt: 't',
      owner: 'guest',
    });
  }
  localStorage.setItem('ith-my-insurance-saved-providers-v1', JSON.stringify(guestProviders));
  handleInsuranceAuthIdentity(ACCOUNT_A);
  writePartitionedItem(
    'ith-my-insurance-saved-providers-v1',
    JSON.stringify(
      Array.from({ length: 50 }, (_, i) => ({
        providerSlug: `a-${i}`,
        providerName: `A ${i}`,
        savedAt: 't',
        owner: ACCOUNT_A,
      })),
    ),
  );
  claimImportedGuestData(ACCOUNT_A);
  const accountRows = JSON.parse(
    localStorage.getItem(storageKeyFor('ith-my-insurance-saved-providers-v1', ACCOUNT_A)) || '[]',
  );
  assert.equal(accountRows.some((row: { providerSlug: string }) => row.providerSlug.startsWith('a-')), true);
  assert.equal(accountRows.length <= 50, true);
  const guestRemain = JSON.parse(localStorage.getItem('ith-my-insurance-saved-providers-v1') || '[]');
  assert.equal(
    guestRemain.some((row: { owner?: string }) => row.owner === ACCOUNT_A),
    false,
  );
  const overflowRaw =
    localStorage.getItem(storageKeyFor('ith-account-overflow-v1', ACCOUNT_A)) || '';
  assert.equal(overflowRaw.includes('g-'), true);
  handleInsuranceAuthIdentity(ACCOUNT_B);
  assert.equal(
    collectLocalProvidersForMerge().some((row) => row.providerSlug.startsWith('g-')),
    false,
  );
});

test('wallet claim appends guest notes to account notes without stamping now', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveResearchWallet(
    {
      version: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
      plans: [],
      doctors: [],
      drugs: [],
      preferences: {},
      notes: 'A cloud notes',
      notesOwner: ACCOUNT_A,
      owner: ACCOUNT_A,
    },
    { preserveUpdatedAt: true },
  );
  handleInsuranceAuthIdentity(null);
  localStorage.setItem(
    'ith:research-wallet:v1',
    JSON.stringify({
      version: 1,
      updatedAt: '2026-06-01T00:00:00.000Z',
      plans: [],
      doctors: [],
      drugs: [],
      preferences: {},
      notes: 'guest note',
      notesOwner: 'guest',
    }),
  );
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestWallet(ACCOUNT_A);
  const wallet = loadResearchWallet();
  assert.equal(wallet.notes.includes('A cloud notes'), true);
  assert.equal(wallet.notes.includes('guest note'), true);
  assert.equal(wallet.updatedAt, '2026-01-01T00:00:00.000Z');
  assert.equal(appendGuestWalletNotes('A', 'B'), 'A\nB');
});

test('claim createPlan keeps providers that were just claimed', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  localStorage.setItem(
    MY_INSURANCE_STORE_KEY,
    JSON.stringify({
      version: 2,
      activePlanId: null,
      plans: [],
      savedProviders: [
        {
          id: 'p1',
          providerSlug: 'claimed-ag',
          providerName: 'Claimed',
          status: 'researching',
          createdAt: 't',
          updatedAt: 't',
          owner: 'guest',
        },
      ],
      owner: 'guest',
    }),
  );
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestData(ACCOUNT_A);
  const state = loadState();
  assert.equal(state.savedProviders.some((p) => p.providerSlug === 'claimed-ag'), true);
  assert.equal(state.plans.length > 0, true);
});

test('failed upload retries calculator snapshots from the account partition', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  addToolSnapshot({ toolId: 'aca_subsidy', title: 'Retry calc', summary: 's', href: '/x' });
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestData(ACCOUNT_A);
  assert.equal(
    guestCalculatorSnapshotsForMerge().some((row) => row.title === 'Retry calc'),
    true,
  );
});

test('signed-in unsave does not strip guest or unlabelled device rows', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  localStorage.setItem(
    MY_INSURANCE_STORE_KEY,
    JSON.stringify({
      version: 2,
      activePlanId: 'plan-g',
      plans: [{ id: 'plan-g', label: 'G', status: 'active', createdAt: 't', updatedAt: 't', savedProviderIds: ['g1'] }],
      savedProviders: [
        {
          id: 'g1',
          providerSlug: 'x-agency',
          providerName: 'X Agency',
          status: 'researching',
          createdAt: 't',
          updatedAt: 't',
        },
      ],
    }),
  );
  localStorage.setItem(
    'ith-my-insurance-saved-providers-v1',
    JSON.stringify([{ providerSlug: 'x-agency', providerName: 'X Agency', savedAt: 't' }]),
  );
  handleInsuranceAuthIdentity(ACCOUNT_A);
  upsertSavedProvider({
    providerSlug: 'x-agency',
    providerName: 'X Agency',
    status: 'researching',
  });
  removeSavedProvider('x-agency');
  assert.equal((localStorage.getItem(MY_INSURANCE_STORE_KEY) || '').includes('x-agency'), true);
  assert.equal(
    (localStorage.getItem('ith-my-insurance-saved-providers-v1') || '').includes('x-agency'),
    true,
  );
});

test('overflow rows leave the shared guest key, clear with the account, and refill', () => {
  installBrowser();
  const doctors = Array.from({ length: MAX_DOCTORS }, (_, i) => ({
    id: `d${i}`,
    npi: String(1000000000 + i),
    name: `C${i}`,
    savedAt: '2027-01-01',
    owner: ACCOUNT_A,
  }));
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveResearchWallet({
    version: 1,
    updatedAt: 't',
    plans: [],
    doctors,
    drugs: [],
    preferences: {},
    notes: '',
    owner: ACCOUNT_A,
  });
  handleInsuranceAuthIdentity(null);
  upsertWalletDoctor({ npi: '9999999999', name: 'GuestDoc' });
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestWallet(ACCOUNT_A);
  stripClaimedGuestWallet(ACCOUNT_A);
  const guestWallet = localStorage.getItem('ith:research-wallet:v1') || '';
  assert.equal(guestWallet.includes('GuestDoc'), false);
  assert.equal(
    loadAccountOverflow(ACCOUNT_A).walletDoctors.some(
      (row) => (row as { name?: string }).name === 'GuestDoc',
    ),
    true,
  );
  saveResearchWallet({
    ...loadResearchWallet(),
    doctors: loadResearchWallet().doctors.slice(0, MAX_DOCTORS - 1),
    owner: ACCOUNT_A,
  });
  assert.equal(
    loadResearchWallet().doctors.some((d) => d.name === 'GuestDoc'),
    true,
  );
  clearAccountPartition(localStorage, ACCOUNT_A);
  assert.equal(localStorage.getItem(storageKeyFor(ACCOUNT_OVERFLOW_KEY, ACCOUNT_A)), null);
});

test('cut guest wallet notes go to overflow and stay off the guest key', () => {
  installBrowser();
  const long = 'A'.repeat(1990);
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveResearchWallet({
    version: 1,
    updatedAt: 't',
    plans: [],
    doctors: [],
    drugs: [],
    preferences: {},
    notes: long,
    notesOwner: ACCOUNT_A,
    owner: ACCOUNT_A,
  });
  handleInsuranceAuthIdentity(null);
  updateWalletNotes('GUESTNOTE important text');
  handleInsuranceAuthIdentity(ACCOUNT_A);
  const guest = guestWalletForAccountUpload(ACCOUNT_A);
  assert.ok(guest);
  const fitted = fitGuestWalletIntoAccount(loadResearchWallet(), guest!, ACCOUNT_A);
  assert.equal(fitted.wallet.notes.startsWith(long), true);
  assert.equal(fitted.wallet.notes.length, MAX_NOTES);
  assert.equal(fitted.leftover.notes.includes('important text'), true);
  claimImportedGuestWallet(ACCOUNT_A);
  stripClaimedGuestWallet(ACCOUNT_A);
  assert.equal((localStorage.getItem('ith:research-wallet:v1') || '').includes('GUESTNOTE'), false);
  assert.equal(loadAccountOverflow(ACCOUNT_A).walletNotes.includes('important text'), true);
  const joined = appendGuestWalletNotesWithOverflow(long, 'GUESTNOTE important text');
  assert.equal(joined.notes.length, MAX_NOTES);
  assert.equal(joined.overflowNotes.includes('important text'), true);
});

test('deleted calculator rows are not re-uploaded after another save', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  addToolSnapshot({ toolId: 'aca_subsidy', title: 'Calc one', summary: 's', href: '/x' });
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestData(ACCOUNT_A);
  const first = guestCalculatorSnapshotsForMerge().find((row) => row.title === 'Calc one');
  assert.ok(first);
  markImportAttemptCompleted(
    localStorage,
    calculatorImportFingerprint(ACCOUNT_A, first!),
  );
  assert.equal(importAttemptCompleted(localStorage, calculatorImportFingerprint(ACCOUNT_A, first!)), true);
  addToolSnapshot({ toolId: 'coverage_needs', title: 'Other calc', summary: 's', href: '/y' });
  const retry = guestCalculatorSnapshotsForMerge();
  assert.equal(retry.some((row) => row.title === 'Calc one'), false);
  assert.equal(retry.some((row) => row.title === 'Other calc'), true);
});

test('combined guest prescriptions are labelled with the account id', async () => {
  const { combinePrescriptionLists } = await import('@/lib/tools/prescription-basket');
  const combined = combinePrescriptionLists(
    [{ id: 'c', name: 'CloudMed', strength: '1', form: 'Tablet', dosage: '1', createdAt: 't', updatedAt: 't', owner: ACCOUNT_A }],
    [{ id: 'g', name: 'GuestMed', strength: '1', form: 'Tablet', dosage: '1', createdAt: 't', updatedAt: 't', owner: 'guest' }],
    ACCOUNT_A,
  );
  assert.equal(combined.find((row) => row.name === 'GuestMed')?.owner, ACCOUNT_A);
});

test('dashboard rejects a missing account id on basket reload', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const src = await fs.readFile(
    path.join(process.cwd(), 'components', 'my-insurance', 'my-insurance-dashboard.tsx'),
    'utf8',
  );
  assert.equal(/next\.ok && \(!next\.accountId \|\| next\.accountId === bound\.accountId\)/.test(src), false);
  assert.equal(/next\.ok && next\.accountId === bound\.accountId/.test(src), true);
});

test('mergeGuestResearchSessionsAction uploads more than the first 20 sessions', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const src = await fs.readFile(
    path.join(process.cwd(), 'actions', 'my-insurance.ts'),
    'utf8',
  );
  assert.equal(/guests\.slice\(0,\s*20\)/.test(src), false);
  assert.equal(/SESSION_MERGE_CAP = 40/.test(src), true);
});

test('unsynced wallet edits apply on top of cloud and stay until a confirmed save', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  upsertWalletPlan({
    planId: 'local-plan',
    planYear: 2026,
    name: 'Local plan',
    issuerName: 'Issuer',
    xrayPath: '/x',
    source: 'plan_explorer',
  });
  updateWalletNotes('device notes');
  assert.equal(Boolean(loadWalletUnsynced(ACCOUNT_A)), true);
  const cloud = {
    version: 1 as const,
    updatedAt: '2026-01-01T00:00:00.000Z',
    plans: [
      {
        id: 'c1',
        planId: 'cloud-plan',
        planYear: 2026,
        name: 'Cloud plan',
        issuerName: 'Issuer',
        xrayPath: '/c',
        savedAt: 't',
        source: 'plan_explorer',
        owner: ACCOUNT_A,
      },
    ],
    doctors: [],
    drugs: [],
    preferences: {},
    notes: 'cloud notes',
    notesOwner: ACCOUNT_A,
    owner: ACCOUNT_A,
  };
  const merged = mergeSignedInWalletFromGuest(ACCOUNT_A, cloud);
  assert.equal(merged.wallet.plans.some((row) => row.planId === 'cloud-plan'), true);
  assert.equal(merged.wallet.plans.some((row) => row.planId === 'local-plan'), true);
  assert.equal(merged.wallet.notes, 'device notes');
  assert.equal(Boolean(loadWalletUnsynced(ACCOUNT_A)), true);
  clearWalletUnsynced(ACCOUNT_A);
  assert.equal(loadWalletUnsynced(ACCOUNT_A), null);
});

test('failed guest wallet import keeps guest items and notes', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  upsertWalletDoctor({ npi: '1234567890', name: 'GuestDoc' });
  updateWalletNotes('guest keep me');
  handleInsuranceAuthIdentity(ACCOUNT_A);
  mergeSignedInWalletFromGuest(ACCOUNT_A, {
    version: 1,
    updatedAt: 't',
    plans: [],
    doctors: [],
    drugs: [],
    preferences: {},
    notes: 'cloud',
    owner: ACCOUNT_A,
  });
  const guest = JSON.parse(localStorage.getItem('ith:research-wallet:v1') || '{}') as {
    notes?: string;
    doctors?: Array<{ name?: string }>;
  };
  assert.equal(guest.notes?.includes('guest keep me'), true);
  assert.equal(guest.doctors?.some((row) => row.name === 'GuestDoc'), true);
});

test('second device does not restore deleted wallet items or old notes', () => {
  installBrowser();
  const cloud = {
    version: 1 as const,
    updatedAt: '2026-12-02T00:00:00.000Z',
    plans: [],
    doctors: [],
    drugs: [],
    preferences: {},
    notes: 'second version',
    notesOwner: ACCOUNT_A,
    owner: ACCOUNT_A,
  };
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveResearchWallet(
    {
      version: 1,
      updatedAt: '2026-12-01T00:00:00.000Z',
      plans: [
        {
          id: 'old',
          planId: 'deleted-on-other-device',
          planYear: 2026,
          name: 'Gone',
          issuerName: 'Issuer',
          xrayPath: '/g',
          savedAt: 't',
          source: 'plan_explorer',
          owner: ACCOUNT_A,
        },
      ],
      doctors: [],
      drugs: [],
      preferences: {},
      notes: 'v1',
      notesOwner: ACCOUNT_A,
      owner: ACCOUNT_A,
    },
    { skipUnsynced: true },
  );
  const merged = mergeSignedInWalletFromGuest(ACCOUNT_A, cloud);
  assert.equal(merged.wallet.notes, 'second version');
  assert.equal(merged.wallet.plans.some((row) => row.planId === 'deleted-on-other-device'), false);
});

test('save-plan reads the cloud wallet and adds instead of replacing', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const src = await fs.readFile(
    path.join(process.cwd(), 'components', 'my-insurance', 'save-research-wallet-button.tsx'),
    'utf8',
  );
  assert.equal(/getResearchWalletCloudAction/.test(src), true);
  assert.equal(/mergeSignedInWalletFromGuest/.test(src), true);
  assert.equal(/setSaved\(true\)/.test(src), true);
  const panel = await fs.readFile(
    path.join(process.cwd(), 'components', 'my-insurance', 'research-wallet-panel.tsx'),
    'utf8',
  );
  assert.equal(/mergeSignedInWalletFromGuest\(bound\.accountId, read\.payload\)/.test(panel), true);
});

test('dirty prescription edits apply on top of the cloud list', async () => {
  const { mergeDirtyPrescriptionsWithCloud } = await import('@/lib/tools/prescription-basket');
  const cloud = [
    {
      id: 'c',
      name: 'CloudMed',
      strength: '1',
      form: 'Tablet' as const,
      dosage: '1',
      createdAt: 't',
      updatedAt: 't',
      owner: ACCOUNT_A,
    },
  ];
  const user = [
    {
      id: 'u',
      name: 'UserMed',
      strength: '2',
      form: 'Tablet' as const,
      dosage: '1',
      createdAt: 't',
      updatedAt: 't',
      owner: ACCOUNT_A,
    },
  ];
  const merged = mergeDirtyPrescriptionsWithCloud(cloud, user, true, ACCOUNT_A);
  assert.equal(merged.some((row) => row.name === 'CloudMed'), true);
  assert.equal(merged.some((row) => row.name === 'UserMed'), true);
  const clean = mergeDirtyPrescriptionsWithCloud(cloud, user, false, ACCOUNT_A);
  assert.equal(clean.some((row) => row.name === 'UserMed'), false);
});

test('fresh device with 80 overflow agencies keeps the overflow row when a new agency is saved', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  pushAccountOverflow(ACCOUNT_A, {
    providers: Array.from({ length: 80 }, (_, i) => ({
      id: `ov-${i}`,
      providerSlug: `ov-${i}`,
      providerName: `Overflow ${i}`,
      profilePath: `/providers/ov-${i}`,
      status: 'researching',
      savedAt: 't',
      updatedAt: 't',
      owner: ACCOUNT_A,
    })),
  });
  upsertSavedProvider({
    providerSlug: 'fresh-81',
    providerName: 'Fresh 81',
    status: 'researching',
  });
  const local = loadState().savedProviders;
  const overflow = loadAccountOverflow(ACCOUNT_A).providers as Array<{ providerSlug?: string }>;
  const slugs = new Set([
    ...local.map((row) => row.providerSlug),
    ...overflow.map((row) => row.providerSlug || ''),
  ]);
  assert.equal(slugs.has('fresh-81'), true);
  assert.equal(slugs.size >= 81, true);
  assert.equal(local.length <= MAX_SAVED_PROVIDERS, true);
  assert.equal(
    overflow.every((row) => Boolean((row as { id?: string }).id)),
    true,
  );
  const attached = local.find((row) => row.providerSlug?.startsWith('ov-'));
  assert.ok(attached?.id);
  assert.ok(attached?.planId);
});

test('guest plan details move into the account and unlabelled legacy plans stay', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  localStorage.setItem(
    MY_INSURANCE_STORE_KEY,
    JSON.stringify({
      version: 2,
      activePlanId: 'g1',
      plans: [
        {
          id: 'g1',
          label: 'Miami health',
          protectFocus: ['health'],
          location: { zip: '33101' },
          notes: 'guest plan note',
          status: 'active',
          createdAt: 't',
          updatedAt: 't',
          savedProviderIds: ['p1'],
        },
      ],
      savedProviders: [
        {
          id: 'p1',
          providerSlug: 'g-ag',
          providerName: 'G',
          status: 'researching',
          createdAt: 't',
          updatedAt: 't',
          owner: 'guest',
        },
      ],
      owner: 'guest',
    }),
  );
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestStore(ACCOUNT_A);
  const account = loadState();
  assert.equal(account.plans.some((plan) => plan.label === 'Miami health'), true);
  assert.equal(account.plans.some((plan) => plan.notes === 'guest plan note'), true);
  assert.equal(account.plans.some((plan) => plan.location?.zip === '33101'), true);

  handleInsuranceAuthIdentity(null);
  localStorage.setItem(
    MY_INSURANCE_STORE_KEY,
    JSON.stringify({
      version: 2,
      activePlanId: 'legacy',
      plans: [
        {
          id: 'legacy',
          label: 'Old unlabeled',
          protectFocus: ['home'],
          location: { city: 'Tampa' },
          notes: 'leave me',
          status: 'active',
          createdAt: 't',
          updatedAt: 't',
          savedProviderIds: [],
        },
      ],
      savedProviders: [],
    }),
  );
  handleInsuranceAuthIdentity(ACCOUNT_B);
  claimImportedGuestStore(ACCOUNT_B);
  const remain = JSON.parse(localStorage.getItem(MY_INSURANCE_STORE_KEY) || '{}') as {
    plans?: Array<{ label?: string }>;
  };
  assert.equal(remain.plans?.some((plan) => plan.label === 'Old unlabeled'), true);
  assert.equal(loadState().plans.some((plan) => plan.label === 'Old unlabeled'), false);
});

test('overflow sessions and providers stay in the merge list while parked', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  pushAccountOverflow(ACCOUNT_A, {
    sessions: [
      {
        id: 'parked-sess',
        title: 'Parked session',
        source: 'profile',
        resumeHref: '/parked-session',
        createdAt: 't',
        owner: ACCOUNT_A,
      },
    ],
    providers: [
      {
        id: 'parked-ag',
        providerSlug: 'parked-ag',
        providerName: 'Parked Ag',
        savedAt: 't',
        owner: ACCOUNT_A,
      },
    ],
  });
  assert.equal(
    guestSessionsForMerge().some((row) => row.resumeHref === '/parked-session'),
    true,
  );
  assert.equal(
    collectLocalProvidersForMerge().some((row) => row.providerSlug === 'parked-ag'),
    true,
  );
});

test('shortlist overflow returns when space frees up', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  pushAccountOverflow(ACCOUNT_A, {
    shortlist: [{ providerSlug: 'parked-short', providerName: 'Parked', savedAt: 't', owner: ACCOUNT_A }],
  });
  saveGuestProvider('keep-a', 'Keep A');
  assert.equal(
    getGuestSavedProviders().some((row) => row.providerSlug === 'parked-short'),
    true,
  );
});

test('collecting guest wallet does not cut overflow notes', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  const long = 'N'.repeat(2500);
  pushAccountOverflow(ACCOUNT_A, { walletNotes: long });
  const collected = collectGuestWalletForAccount(ACCOUNT_A);
  assert.equal((collected?.notes || '').length, 2500);
  assert.equal(joinWalletNotesUncut('A', long).length > MAX_NOTES, true);
});

test('editing wallet notes does not drip overflow notes back one character at a time', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  const long = 'A'.repeat(1990);
  saveResearchWallet(
    {
      version: 1,
      updatedAt: 't',
      plans: [],
      doctors: [],
      drugs: [],
      preferences: {},
      notes: long,
      notesOwner: ACCOUNT_A,
      owner: ACCOUNT_A,
    },
    { skipUnsynced: true },
  );
  pushAccountOverflow(ACCOUNT_A, { walletNotes: 'OVERFLOW-NOTES' });
  updateWalletNotes(`${long}x`);
  assert.equal(loadResearchWallet().notes.includes('OVERFLOW-NOTES'), false);
  assert.equal(loadAccountOverflow(ACCOUNT_A).walletNotes.includes('OVERFLOW-NOTES'), true);
});

test('clearing the wallet also clears wallet overflow', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  pushAccountOverflow(ACCOUNT_A, {
    walletPlans: [
      {
        id: 'p',
        planId: 'x',
        planYear: 2026,
        name: 'P',
        issuerName: 'I',
        xrayPath: '/x',
        savedAt: 't',
        source: 'plan_explorer',
      },
    ],
    walletNotes: 'parked',
  });
  clearResearchWalletLocal();
  assert.equal(loadAccountOverflow(ACCOUNT_A).walletPlans.length, 0);
  assert.equal(loadAccountOverflow(ACCOUNT_A).walletNotes, '');
});

test('finalize does not park copies of rows already in the wallet', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  upsertWalletDoctor({ npi: '1234567890', name: 'Kept' });
  finalizeWalletGuestClaim(ACCOUNT_A, {
    plans: [],
    doctors: [{ id: 'd', npi: '1234567890', name: 'Kept', savedAt: 't', owner: ACCOUNT_A }],
    drugs: [],
    notes: '',
  });
  assert.equal(
    loadAccountOverflow(ACCOUNT_A).walletDoctors.some(
      (row) => (row as { npi?: string }).npi === '1234567890',
    ),
    false,
  );
});

test('unsave then a new guest save can import while deleted calculator ids stay deleted', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  upsertSavedProvider({
    providerSlug: 'x-agency',
    providerName: 'X Agency',
    status: 'researching',
  });
  markImportAttemptCompleted(localStorage, `${ACCOUNT_A}:provider:x-agency`);
  removeSavedProvider('x-agency');
  handleInsuranceAuthIdentity(null);
  upsertSavedProvider({
    providerSlug: 'x-agency',
    providerName: 'X Agency',
    status: 'researching',
  });
  const guestRow = loadState().savedProviders.find((row) => row.providerSlug === 'x-agency');
  assert.ok(guestRow);
  handleInsuranceAuthIdentity(ACCOUNT_A);
  assert.equal(providerBlockedByUnsave(localStorage, ACCOUNT_A, guestRow!), false);

  handleInsuranceAuthIdentity(null);
  const first = addToolSnapshot({ toolId: 'aca_subsidy', title: 'Same title', summary: 's', href: '/x' });
  assert.ok(first);
  handleInsuranceAuthIdentity(ACCOUNT_A);
  markImportAttemptCompleted(localStorage, calculatorImportFingerprint(ACCOUNT_A, first!));
  removeToolSnapshot(first!.id);
  handleInsuranceAuthIdentity(null);
  const second = addToolSnapshot({ toolId: 'aca_subsidy', title: 'Same title', summary: 's', href: '/x' });
  assert.ok(second);
  handleInsuranceAuthIdentity(ACCOUNT_A);
  const retry = guestCalculatorSnapshotsForMerge();
  assert.equal(retry.some((row) => row.id === first!.id), false);
  assert.equal(retry.some((row) => row.id === second!.id), true);
});

test('guest wallet claim moves rows off the shared key before cloud save', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  upsertWalletDoctor({ npi: '8888888888', name: 'GuestDoc' });
  updateWalletNotes('GUESTNOTE');
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestWallet(ACCOUNT_A);
  assert.equal((localStorage.getItem('ith:research-wallet:v1') || '').includes('GuestDoc'), false);
  assert.equal(loadResearchWallet().doctors.some((row) => row.name === 'GuestDoc'), true);
  assert.equal(loadResearchWallet().notes.includes('GUESTNOTE'), true);
  const unsynced = loadWalletUnsynced(ACCOUNT_A);
  assert.equal(Boolean(unsynced?.doctors.some((row) => row.name === 'GuestDoc')), true);
  handleInsuranceAuthIdentity(ACCOUNT_B);
  assert.equal(guestWalletForAccountUpload(ACCOUNT_B), null);
  assert.equal(loadResearchWallet().doctors.some((row) => row.name === 'GuestDoc'), false);
});

test('overflow refill marks the refilled row unsynced', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveResearchWallet({
    version: 1,
    updatedAt: 't',
    plans: [],
    doctors: Array.from({ length: MAX_DOCTORS }, (_, i) => ({
      id: `d${i}`,
      npi: String(1000000000 + i),
      name: `C${i}`,
      savedAt: '2025-01-01',
      owner: ACCOUNT_A,
    })),
    drugs: [],
    preferences: {},
    notes: 'n',
    owner: ACCOUNT_A,
  });
  handleInsuranceAuthIdentity(null);
  upsertWalletDoctor({ npi: '9999999999', name: 'GuestDoc' });
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestWallet(ACCOUNT_A);
  assert.equal(
    loadAccountOverflow(ACCOUNT_A).walletDoctors.some(
      (row) => (row as { name?: string }).name === 'GuestDoc',
    ),
    true,
  );
  const kept = loadResearchWallet().doctors.filter((row) => row.id !== 'd3');
  saveResearchWallet({ ...loadResearchWallet(), doctors: kept, owner: ACCOUNT_A });
  assert.equal(loadResearchWallet().doctors.some((row) => row.name === 'GuestDoc'), true);
  assert.equal(
    Boolean(loadWalletUnsynced(ACCOUNT_A)?.doctors.some((row) => row.name === 'GuestDoc')),
    true,
  );
});

test('Save plan is blocked when the wallet plan list is at its cap', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveResearchWallet({
    version: 1,
    updatedAt: 't',
    plans: Array.from({ length: MAX_PLANS }, (_, i) => ({
      id: `p${i}`,
      planId: `P${i}`,
      planYear: 2026,
      name: `PN${i}`,
      issuerName: 'I',
      xrayPath: '/x',
      savedAt: 't',
      source: 'x',
      owner: ACCOUNT_A,
    })),
    doctors: [],
    drugs: [],
    preferences: {},
    notes: 'n',
    owner: ACCOUNT_A,
  });
  assert.equal(walletPlanWouldExceedCap({ planId: 'GP', planYear: 2026 }), true);
  const before = loadResearchWallet().plans.length;
  upsertWalletPlan({
    planId: 'GP',
    planYear: 2026,
    name: 'NewPlan',
    issuerName: 'I',
    xrayPath: '/x',
    source: 'x',
  });
  assert.equal(loadResearchWallet().plans.length, before);
  assert.equal(loadResearchWallet().plans.some((row) => row.name === 'NewPlan'), false);
  assert.equal(WALLET_FULL_MESSAGE.includes('wallet is full'), true);
});

test('a finished save keeps unsynced edits made while that save ran', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  updateWalletNotes('first second');
  const included = snapshotWalletUnsynced(ACCOUNT_A);
  updateWalletNotes('first second THIRD');
  upsertWalletDoctor({ npi: '3333333333', name: 'DuringSave' });
  clearWalletUnsyncedIncluded(ACCOUNT_A, included);
  const leftover = loadWalletUnsynced(ACCOUNT_A);
  assert.equal(leftover?.notes, 'first second THIRD');
  assert.equal(Boolean(leftover?.doctors.some((row) => row.name === 'DuringSave')), true);
});

test('a guest doctor removed after a failed import does not return on the next merge', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  upsertWalletDoctor({ npi: '8888888888', name: 'GuestDoc' });
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestWallet(ACCOUNT_A);
  const doctor = loadResearchWallet().doctors[0];
  assert.equal(doctor?.name, 'GuestDoc');
  removeWalletDoctor(doctor!.id);
  assert.equal(loadResearchWallet().doctors.length, 0);
  const merged = mergeSignedInWalletFromGuest(ACCOUNT_A, {
    version: 1,
    updatedAt: 't',
    plans: [],
    doctors: [],
    drugs: [],
    preferences: {},
    notes: '',
    owner: ACCOUNT_A,
  });
  assert.equal(merged.wallet.doctors.some((row) => row.name === 'GuestDoc'), false);
});

test('createPlan guest plans are labelled and all of them carry into the account', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  createPlan({
    label: 'Home plan',
    notes: 'roof notes',
    protectFocus: ['health'],
    location: { zip: '33101', state: 'FL' },
  });
  createPlan({
    label: 'Car plan',
    notes: 'car notes',
    protectFocus: ['health'],
    location: { zip: '33101', state: 'FL' },
  });
  const guestPlans = loadState().plans;
  assert.equal(guestPlans.every((plan) => plan.owner === 'guest'), true);
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestStore(ACCOUNT_A);
  const account = loadState().plans.map((plan) => plan.label).sort();
  assert.equal(account.includes('Home plan'), true);
  assert.equal(account.includes('Car plan'), true);
  const guestRemain = JSON.parse(localStorage.getItem(MY_INSURANCE_STORE_KEY) || '{"plans":[]}').plans as Array<{
    label?: string;
  }>;
  assert.equal(guestRemain.some((plan) => plan.label === 'Home plan'), false);
  assert.equal(guestRemain.some((plan) => plan.label === 'Car plan'), false);
});

function fullCloudWallet() {
  return {
    version: 1 as const,
    updatedAt: 't',
    plans: Array.from({ length: MAX_PLANS }, (_, i) => ({
      id: `p${i}`,
      planId: `P${i}`,
      planYear: 2026,
      name: `PN${i}`,
      issuerName: 'I',
      xrayPath: '/x',
      savedAt: 't',
      source: 'x',
      owner: ACCOUNT_A,
    })),
    doctors: Array.from({ length: MAX_DOCTORS }, (_, i) => ({
      id: `d${i}`,
      npi: String(1000000000 + i),
      name: `C${i}`,
      savedAt: 't',
      owner: ACCOUNT_A,
    })),
    drugs: Array.from({ length: 30 }, (_, i) => ({
      id: `r${i}`,
      rxcui: String(100 + i),
      name: `R${i}`,
      savedAt: 't',
      owner: ACCOUNT_A,
    })),
    preferences: {},
    notes: 'n',
    notesOwner: ACCOUNT_A,
    owner: ACCOUNT_A,
  };
}

test('cap-skipped unsynced wallet rows park in overflow instead of dropping', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  upsertWalletDoctor({ npi: '9999999999', name: 'GuestDoc' });
  upsertWalletDrug({ rxcui: '9999', name: 'GuestDrug' });
  upsertWalletPlan({
    planId: 'GP',
    planYear: 2026,
    name: 'GuestPlan',
    issuerName: 'I',
    xrayPath: '/x',
    source: 'x',
  });
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestWallet(ACCOUNT_A);
  const merged = mergeSignedInWalletFromGuest(ACCOUNT_A, fullCloudWallet());
  assert.equal(merged.leftover.doctors.some((row) => row.name === 'GuestDoc'), true);
  assert.equal(merged.leftover.drugs.some((row) => row.name === 'GuestDrug'), true);
  assert.equal(merged.leftover.plans.some((row) => row.name === 'GuestPlan'), true);
  saveResearchWallet(merged.wallet, { skipUnsynced: true, preserveUpdatedAt: true });
  clearWalletUnsynced(ACCOUNT_A);
  finalizeWalletGuestClaim(ACCOUNT_A, merged.leftover);
  const overflow = loadAccountOverflow(ACCOUNT_A);
  assert.equal(overflow.walletDoctors.some((row) => (row as { name?: string }).name === 'GuestDoc'), true);
  assert.equal(overflow.walletDrugs.some((row) => (row as { name?: string }).name === 'GuestDrug'), true);
  assert.equal(overflow.walletPlans.some((row) => (row as { name?: string }).name === 'GuestPlan'), true);
  assert.equal((localStorage.getItem('ith:research-wallet:v1') || '').includes('GuestDoc'), false);
});

test('a parked guest note stays in overflow while notesTouched until it fits in full', () => {
  installBrowser();
  handleInsuranceAuthIdentity(null);
  updateWalletNotes('GUESTNOTE important');
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestWallet(ACCOUNT_A);
  const cloud = {
    version: 1 as const,
    updatedAt: 't',
    plans: [],
    doctors: [],
    drugs: [],
    preferences: {},
    notes: 'A'.repeat(1995),
    notesOwner: ACCOUNT_A,
    owner: ACCOUNT_A,
  };
  const claimed = mergeSignedInWalletFromGuest(ACCOUNT_A, cloud);
  saveResearchWallet(claimed.wallet, { skipUnsynced: true, preserveUpdatedAt: true });
  finalizeWalletGuestClaim(ACCOUNT_A, claimed.leftover);
  assert.equal(loadAccountOverflow(ACCOUNT_A).walletNotes.includes('GUESTNOTE'), true);

  const current = loadResearchWallet().notes;
  updateWalletNotes(current.slice(0, -1) + 'B');
  const afterChar = mergeSignedInWalletFromGuest(ACCOUNT_A, {
    ...cloud,
    notes: loadResearchWallet().notes,
  });
  finalizeWalletGuestClaim(ACCOUNT_A, afterChar.leftover);
  assert.equal(loadAccountOverflow(ACCOUNT_A).walletNotes.includes('important'), true);
  assert.equal(afterChar.wallet.notes.includes('GUESTNOTE important'), false);

  updateWalletNotes(loadResearchWallet().notes.slice(200));
  const afterDelete = mergeSignedInWalletFromGuest(ACCOUNT_A, {
    ...cloud,
    notes: loadResearchWallet().notes,
  });
  saveResearchWallet(afterDelete.wallet, { skipUnsynced: true });
  finalizeWalletGuestClaim(ACCOUNT_A, afterDelete.leftover);
  assert.equal(loadResearchWallet().notes.includes('important'), true);
  assert.equal((loadAccountOverflow(ACCOUNT_A).walletNotes || '').includes('important'), false);
});

test('Save research to wallet is blocked when a doctor does not fit', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  saveResearchWallet(
    {
      version: 1,
      updatedAt: 't',
      plans: [],
      doctors: Array.from({ length: MAX_DOCTORS }, (_, i) => ({
        id: `d${i}`,
        npi: String(1000000000 + i),
        name: `C${i}`,
        savedAt: 't',
        owner: ACCOUNT_A,
      })),
      drugs: [],
      preferences: {},
      notes: '',
      owner: ACCOUNT_A,
    },
    { skipUnsynced: true },
  );
  assert.equal(
    explorerSessionCannotFit(loadResearchWallet(), { doctors: [{ npi: '4444444444' }] }),
    true,
  );
  const after = saveExplorerSessionToWallet({
    zip: '33101',
    doctors: [{ npi: '4444444444', name: 'SessDoc' }],
  });
  assert.equal(after.doctors.some((row) => row.name === 'SessDoc'), false);
  assert.equal(WALLET_FULL_MESSAGE.includes('wallet is full'), true);
});

test('guest coverage plans past 25 park in overflow and refill after a delete', () => {
  installBrowser();
  handleInsuranceAuthIdentity(ACCOUNT_A);
  for (let i = 0; i < 24; i += 1) {
    createPlan({ label: `Acc ${i}`, notes: `acc ${i}` });
  }
  handleInsuranceAuthIdentity(null);
  for (const label of ['G one', 'G two', 'G three']) {
    createPlan({
      label,
      notes: `gnote ${label}`,
      protectFocus: ['health'],
      location: { zip: '33101', state: 'FL' },
    });
  }
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestStore(ACCOUNT_A);
  const account24 = loadState().plans;
  const overflow24 = loadAccountOverflow(ACCOUNT_A).plans as Array<{
    label?: string;
    notes?: string;
    location?: { zip?: string };
    protectFocus?: string[];
  }>;
  const guest24 = JSON.parse(localStorage.getItem(MY_INSURANCE_STORE_KEY) || '{"plans":[]}').plans as Array<{
    notes?: string;
  }>;
  const all24 = [...account24, ...overflow24];
  assert.equal(account24.length, 25);
  assert.equal(account24.some((plan) => plan.label === 'Acc 0'), true);
  assert.equal(account24.some((plan) => plan.label === 'Acc 23'), true);
  assert.equal(all24.filter((plan) => String(plan.notes || '').includes('gnote')).length, 3);
  assert.equal(overflow24.some((plan) => (plan.notes || '').includes('gnote')), true);
  assert.equal(
    overflow24.every(
      (plan) =>
        Boolean(plan.label) &&
        Boolean(plan.notes) &&
        Boolean(plan.location?.zip) &&
        Array.isArray(plan.protectFocus),
    ),
    true,
  );
  assert.equal(guest24.some((plan) => (plan.notes || '').includes('gnote')), false);

  const extra = account24.find((plan) => plan.label?.startsWith('Acc '));
  assert.ok(extra);
  deletePlan(extra!.id);
  const afterDelete = loadState().plans;
  assert.equal(afterDelete.length, 25);
  assert.equal(afterDelete.some((plan) => (plan.notes || '').includes('gnote')), true);

  handleInsuranceAuthIdentity(null);
  localStorage.removeItem(MY_INSURANCE_STORE_KEY);
  handleInsuranceAuthIdentity(ACCOUNT_A);
  clearAccountPartition(localStorage, ACCOUNT_A);
  handleInsuranceAuthIdentity(ACCOUNT_A);
  for (let i = 0; i < 25; i += 1) {
    createPlan({ label: `Full ${i}`, notes: `full ${i}` });
  }
  handleInsuranceAuthIdentity(null);
  createPlan({
    label: 'G overflow',
    notes: 'gnote overflow',
    protectFocus: ['home'],
    location: { zip: '33101' },
  });
  handleInsuranceAuthIdentity(ACCOUNT_A);
  claimImportedGuestStore(ACCOUNT_A);
  assert.equal(loadState().plans.length, 25);
  assert.equal(
    loadAccountOverflow(ACCOUNT_A).plans.some(
      (row) => (row as { notes?: string }).notes === 'gnote overflow',
    ),
    true,
  );
  const guest25 = JSON.parse(localStorage.getItem(MY_INSURANCE_STORE_KEY) || '{"plans":[]}').plans as Array<{
    notes?: string;
  }>;
  assert.equal(guest25.some((plan) => plan.notes === 'gnote overflow'), false);
});
