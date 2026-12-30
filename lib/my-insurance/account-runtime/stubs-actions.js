const S = () => globalThis.__srv;
let q = Promise.resolve();
const act =
  (name, fn) =>
  (...a) => {
    const r = q.then(async () => {
      const u = S().user;
      const d = S().delays?.[name] ?? S().delay ?? 0;
      S().log.push(name + ':' + (u ? u.id[0] : '-'));
      if (S().throws?.[name]) {
        S().throws[name]--;
        if (d) await new Promise((res) => setTimeout(res, d));
        throw new Error('Failed to fetch');
      }
      const F = S().fail?.[name];
      if (F) {
        S().fail[name]--;
        if (d) await new Promise((res) => setTimeout(res, d));
        return { ok: false, error: 'synthetic failure' };
      }
      const out = await fn(u, ...a);
      if (d) await new Promise((res) => setTimeout(res, d));
      return out;
    });
    q = r.catch(() => {});
    return r;
  };
const c = (u) => (S().cloud[u.id] ??= { providers: [], sessions: [], basket: null, wallet: null, calcs: [] });

export const ensureUserProfileAction = act('ensureUserProfileAction', async (u) => ({ ok: !!u }));
const expectedOf = (u, ...a) => {
  const last = a[a.length - 1];
  if (typeof last === 'string') return last;
  if (last && typeof last === 'object' && typeof last.expectedAccountId === 'string') {
    return last.expectedAccountId;
  }
  const first = a[0];
  if (first && typeof first === 'object' && typeof first.expectedAccountId === 'string') {
    return first.expectedAccountId;
  }
  return undefined;
};
const bind = (u, ...a) => {
  if (!u) return { ok: false, error: 'x' };
  const expected = expectedOf(u, ...a);
  if (!expected || expected !== u.id) return { ok: false, error: 'account_mismatch' };
  return null;
};

export const getMyInsuranceDashboardData = act('getMyInsuranceDashboardData', async (u) =>
  u
    ? {
        userId: u.id,
        accountId: u.id,
        savedProviders: c(u).providers.map((p) => ({ ...p })),
        drugBasket: c(u).basket,
        calculatorResults: [],
        comparisons: [],
        myReviews: [],
        researchSessions: c(u).sessions.map((title) => ({ title, resumeHref: '/r' })),
        freshnessItems: [],
        email: u.email,
      }
    : null,
);
export const listSavedProviderSlugsAction = act('listSavedProviderSlugsAction', async (u) =>
  u ? { accountId: u.id, slugs: c(u).providers.map((p) => p.provider_slug) } : { accountId: null, slugs: [] },
);
export const mergeGuestProvidersAction = act('mergeGuestProvidersAction', async (u, g, expected) => {
  if (!u) return { ok: false, error: 'x' };
  if (expected && expected !== u.id) return { ok: false, error: 'account_mismatch' };
  let m = 0;
  for (const r of g) {
    if (r.owner && r.owner !== 'guest' && r.owner !== u.id) continue;
    if (r.owner == null) continue;
    if (!c(u).providers.some((p) => p.provider_slug === r.providerSlug)) {
      c(u).providers.push({ provider_slug: r.providerSlug, provider_name: r.providerName });
    }
    m += 1;
  }
  return { ok: true, merged: m };
});
export const mergeGuestResearchSessionsAction = act(
  'mergeGuestResearchSessionsAction',
  async (u, g, expected) => {
    if (!u) return { ok: false };
    if (expected && expected !== u.id) return { ok: false, error: 'account_mismatch' };
    const existing = new Set(c(u).sessions);
    for (const r of g.slice(0, 20)) {
      if (existing.has(r.title)) continue;
      c(u).sessions.push(r.title);
      existing.add(r.title);
    }
    return { ok: true, merged: g.length };
  },
);
export const mergeGuestCalculatorSnapshotsAction = act(
  'mergeGuestCalculatorSnapshotsAction',
  async (u, g, expected) => {
    if (expected && u && expected !== u.id) return { ok: false, error: 'account_mismatch' };
    if (u) c(u).calcs.push(...g.map((x) => x.title));
    return { ok: !!u, merged: 0 };
  },
);
export const saveResearchSessionAction = act(
  'saveResearchSessionAction',
  async (u, i, _opts, expected) => {
    const n = bind(u, i, _opts, expected);
    if (n) return n;
    c(u).sessions.push(i);
    return { ok: true, id: 'x' };
  },
);
export const saveProviderAction = act('saveProviderAction', async (u, i, expected) => {
  const n = bind(u, i, expected);
  if (n) return n;
  c(u).providers.push({ provider_slug: i.providerSlug, provider_name: i.providerName });
  return { ok: true };
});
export const removeProviderAction = act('removeProviderAction', async (u, s, expected) => {
  const n = bind(u, s, expected);
  if (n) return n;
  if (S().failRemove) return { ok: false, error: 'unsave_failed' };
  c(u).providers = c(u).providers.filter((p) => p.provider_slug !== s);
  return { ok: true };
});
export const getDrugBasketAction = act('getDrugBasketAction', async (u) =>
  u ? { ok: true, basket: c(u).basket, accountId: u.id } : { ok: false, error: 'x' },
);
export const saveDrugBasketAction = act('saveDrugBasketAction', async (u, i, expected) => {
  const n = bind(u, i, expected);
  if (n) return n;
  c(u).basket = { id: 'b', user_id: u.id, name: 'rx', items: i.items };
  return { ok: true, basketId: 'b' };
});
export const getResearchWalletCloudAction = act('getResearchWalletCloudAction', async (u) =>
  u ? { ok: true, payload: c(u).wallet, accountId: u.id } : { ok: false, error: 'x' },
);
export const saveResearchWalletCloudAction = act('saveResearchWalletCloudAction', async (u, w, expected) => {
  const n = bind(u, w, expected);
  if (n) return n;
  c(u).wallet = w;
  return { ok: true };
});
export const signOutAction = act('signOutAction', async () => {
  S().user = null;
  document.cookie = 'ith-account-plan-release=1; path=/';
});
const no = (n) => act(n, async () => ({ ok: true }));
export const deleteResearchWalletCloudAction = act('deleteResearchWalletCloudAction', async (u, expected) => {
  const n = bind(u, expected);
  if (n) return n;
  if (S().failWalletClear) return { ok: false, error: 'clear_failed' };
  c(u).wallet = null;
  return { ok: true };
});
export const deleteDrugBasketAction = act('deleteDrugBasketAction', async (u, expected) => {
  const n = bind(u, expected);
  if (n) return n;
  c(u).basket = null;
  return { ok: true };
});
export const emailDrugBasketAction = no('d3');
export const removeDrugBasketItemAction = act('removeDrugBasketItemAction', async (u, id, expected) => {
  const n = bind(u, id, expected);
  if (n) return n;
  if (c(u).basket) {
    c(u).basket = {
      ...c(u).basket,
      items: (c(u).basket.items || []).filter((item) => item.id !== id),
    };
  }
  return { ok: true };
});
export const deleteComparisonAction = no('d5');
export const deleteMyReviewAction = no('d6');
export const deleteCalculatorResultAction = no('d7');
export const deleteResearchSessionAction = no('d8');
export const saveCalculatorResultAction = act('saveCalculatorResultAction', async (u, i, expected) => {
  const n = bind(u, i, expected);
  if (n) return n;
  c(u).calcs.push(i.title);
  return { ok: true, id: 'x' };
});
export const saveComparisonAction = no('d10');
export const submitProviderReviewAction = no('d11');
export const getComparisonAction = no('d12');
export const sendWelcomeIfNeededAction = no('d13');
export const deleteAccountAction = act('deleteAccountAction', async (u) => {
  (S().deleted ??= []).push(u.email);
  return { deleted: true };
});
export const exportAccountDataAction = act('exportAccountDataAction', async (u, expected) => {
  const n = bind(u, expected);
  if (n) return n;
  if (S().exportFail) throw new Error('export_read_failed:wallets');
  return { exportedAt: 't', email: u?.email, savedProviders: [] };
});
export const prepareInsuranceParentHandoffAction = act('d16', async () => ({ ok: false }));
