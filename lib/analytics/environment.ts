export type AnalyticsEnvironment = 'production' | 'preview' | 'development';

let runtimeEnvironment: AnalyticsEnvironment | null = null;

export function normalizeAnalyticsEnvironment(value: string | null | undefined): AnalyticsEnvironment {
  if (value === 'production' || value === 'preview' || value === 'development') return value;
  return 'development';
}

/** Server layouts pass VERCEL_ENV into the client. Process env is the fallback for tests. */
export function setRuntimeAnalyticsEnvironment(value: string | null | undefined): void {
  runtimeEnvironment = normalizeAnalyticsEnvironment(value);
}

export function resetRuntimeAnalyticsEnvironmentForTests(): void {
  runtimeEnvironment = null;
}

export function analyticsEnvironment(): AnalyticsEnvironment {
  if (runtimeEnvironment) return runtimeEnvironment;
  const vercel = process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL_ENV;
  if (vercel === 'production') return 'production';
  if (vercel === 'preview') return 'preview';
  return 'development';
}

/**
 * Production token. Only NEXT_PUBLIC_POSTHOG_KEY turns collection on.
 * NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is ignored so an old name cannot enable it.
 */
export function posthogProjectToken(): string {
  return (process.env.NEXT_PUBLIC_POSTHOG_KEY || '').trim();
}

/** @deprecated Use posthogProjectToken. */
export function posthogKey(): string {
  return posthogProjectToken();
}

export function posthogHost(): string {
  return (process.env.NEXT_PUBLIC_POSTHOG_HOST || '').trim();
}

/**
 * GPC and Do Not Track do not block PostHog unless this is exactly `honor`.
 * Unset, blank, and every other value keep today's behavior: those signals are ignored.
 * Do not trim.
 */
export function posthogHonorsPrivacySignals(): boolean {
  return process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS === 'honor';
}

export type BrowserPrivacySignals = { gpc: boolean; dnt: string | null };

export function readBrowserPrivacySignals(): BrowserPrivacySignals {
  if (typeof navigator === 'undefined') return { gpc: false, dnt: null };
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; doNotTrack?: string | null };
  const dnt = nav.doNotTrack;
  return {
    gpc: nav.globalPrivacyControl === true,
    dnt: dnt == null ? null : String(dnt),
  };
}

export function privacySignalBlocksPosthog(signal: BrowserPrivacySignals = readBrowserPrivacySignals()): boolean {
  if (!posthogHonorsPrivacySignals()) return false;
  return signal.gpc || signal.dnt === '1' || signal.dnt === 'yes';
}

/** Admin screens are never collected, including after a client-side navigation. */
export function isPosthogAdminPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const path = pathname.split('?')[0]?.split('#')[0] || '/';
  return path === '/admin' || path.startsWith('/admin/');
}

/**
 * Auth and callback routes carry one-time codes. Move only excludes /admin;
 * Insurance also excludes these because magic-link and network-handoff live here.
 */
export function isPosthogAuthPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const path = pathname.split('?')[0]?.split('#')[0] || '/';
  if (path === '/auth/callback' || path.startsWith('/auth/callback/')) return true;
  if (path === '/auth/confirm' || path.startsWith('/auth/confirm/')) return true;
  if (path === '/auth/network-handoff' || path.startsWith('/auth/network-handoff/')) return true;
  if (path.startsWith('/api/auth/')) return true;
  if (path.startsWith('/api/specialist-identity/')) return true;
  return false;
}

export function isPosthogExcludedPath(pathname: string | null | undefined): boolean {
  return isPosthogAdminPath(pathname) || isPosthogAuthPath(pathname);
}

export function shouldEnablePosthog(): boolean {
  if (analyticsEnvironment() !== 'production') return false;
  if (!posthogProjectToken() || !posthogHost()) return false;
  if (privacySignalBlocksPosthog()) return false;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) return false;
    if (typeof navigator !== 'undefined' && navigator.webdriver) return false;
  }
  return true;
}
