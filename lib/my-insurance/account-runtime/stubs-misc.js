import React from 'react';

export function createBrowserSupabaseClient() {
  return (globalThis.__client ??= {
    cbs: new Set(),
    auth: {
      getUser: async () => {
        const u = globalThis.__srv.user;
        await new Promise((r) => setTimeout(r, globalThis.__srv.authDelay ?? 0));
        return { data: { user: u } };
      },
      onAuthStateChange(cb) {
        globalThis.__client.cbs.add(cb);
        return { data: { subscription: { unsubscribe() { globalThis.__client.cbs.delete(cb); } } } };
      },
      signOut: async () => {
        globalThis.__srv.user = null;
        for (const cb of globalThis.__client.cbs) cb('SIGNED_OUT', null);
      },
    },
  });
}
export const isSupabaseConfigured = () => true;
const router = { refresh() {}, push() {}, replace() {} };
export const useRouter = () => router;
export const usePathname = () => '/my-insurance';
export const useSearchParams = () => new URLSearchParams();
export default function Link({ href, children, ...p }) {
  return React.createElement('a', { href: String(href), ...p }, children);
}
const t = () => {};
export const toast = Object.assign(t, { success: t, error: t, message: t });
export const trackMarketplaceEvent = () => {};
export const captureTrustEvent = () => {};
