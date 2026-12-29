import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyServerAccountPlanRelease,
  handleInsuranceAuthIdentity,
} from './account-tab';
import { ACCOUNT_PLAN_RELEASE_COOKIE } from './account-plan-release-cookie';
import {
  ACTIVE_PARTITION_KEY,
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
import { filterGuestRowsForAccountUpload } from './local-merge';
import {
  collectLocalProvidersForMerge,
  importCloudProvidersIntoLocal,
} from './auth-continuity';
import { getBaseGuestSavedProviders, getGuestSavedProviders, saveGuestProvider } from './guest-storage';
import { loadResearchWallet, saveResearchWallet } from './research-wallet';
import { MY_INSURANCE_STORE_KEY } from './constants';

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
