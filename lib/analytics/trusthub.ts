'use client';

import { analyticsEnvironment, isPosthogExcludedPath, shouldEnablePosthog } from './environment';
import { getPosthogBrowser, peekPosthogBrowser } from './posthog-browser';
import {
  analyticsDistinctId,
  boundedToken,
  sanitizeAnalyticsUrl,
  stateCode,
  stripForbiddenProperties,
} from './privacy';
import { TRUSTHUB_HUB, type TrustHubEventName, type TrustHubEventProperties } from './trusthub-events';

export type TrustHubCaptureOptions = {
  /** Use before a navigation that unloads the page. */
  sendBeforeUnload?: boolean;
};

let lastPageviewKey = '';

export function commonTrustHubProperties(
  extra?: Partial<TrustHubEventProperties>,
): Record<string, string | number | boolean> {
  const state = stateCode(extra?.state);
  const capabilityState = boundedToken(extra?.capability_state);
  return stripForbiddenProperties({
    hub: TRUSTHUB_HUB,
    environment: analyticsEnvironment(),
    ...extra,
    state,
    capability_state: capabilityState,
    surface: boundedToken(extra?.surface),
    specialist_hub: boundedToken(extra?.specialist_hub),
  });
}

export function captureTrustEvent(
  event: TrustHubEventName | string,
  properties?: Partial<TrustHubEventProperties>,
  options?: TrustHubCaptureOptions,
): void {
  try {
    if (!shouldEnablePosthog()) return;
    if (typeof window !== 'undefined' && isPosthogExcludedPath(window.location.pathname)) return;
    const payload = commonTrustHubProperties(properties);
    void getPosthogBrowser()
      .then((posthog) => {
        if (!posthog) return;
        if (options?.sendBeforeUnload) {
          posthog.capture(event, payload, { send_instantly: true, transport: 'sendBeacon' });
          return;
        }
        posthog.capture(event, payload);
      })
      .catch(() => undefined);
  } catch {
    // Observability must never break product flows.
  }
}

/** In-memory pageview dedupe key: the full location without the hash. Never sent to PostHog. */
export function pageviewDedupeKey(pathname: string, href?: string): string {
  return (href || pathname || '/').split('#')[0] || '/';
}

export function captureSanitizedPageview(pathname: string, href?: string): void {
  try {
    if (isPosthogExcludedPath(pathname)) return;
    const path = (pathname || '/').split('?')[0] || '/';
    const current = sanitizeAnalyticsUrl(href || pathname) || path;
    // Dedupe on the full in-memory location (never sent) so a new Ask/directory
    // query on the same path still records a pageview, while React re-renders of
    // the same location do not double count. Only the sanitized URL is captured.
    const dedupeKey = pageviewDedupeKey(pathname, href);
    if (lastPageviewKey === dedupeKey) return;
    lastPageviewKey = dedupeKey;
    captureTrustEvent('$pageview', {
      surface: 'app_router',
      $pathname: path,
      $current_url: current,
    });
  } catch {
    // ignore
  }
}

export function resetPageviewDedupeForTests(): void {
  lastPageviewKey = '';
}

export type PosthogIdentityClient = {
  identify: (distinctId: string, properties?: Record<string, string>) => void;
  reset: () => void;
  _isIdentified?: () => boolean;
};

/**
 * Signed-in: identify the opaque account id and the hub only.
 * Signed-out: reset only when PostHog still has an identified person, so a
 * guest session is not rotated on every page load.
 */
export function syncPosthogIdentity(
  client: PosthogIdentityClient | null,
  distinctId: string | null | undefined,
): 'identified' | 'reset' | 'skipped' {
  if (!client) return 'skipped';
  const accountId = analyticsDistinctId(distinctId);
  if (accountId) {
    client.identify(accountId, { hub: TRUSTHUB_HUB });
    return 'identified';
  }
  if (client._isIdentified?.()) {
    client.reset();
    return 'reset';
  }
  return 'skipped';
}

export function identifyTrustHubUser(distinctId: string | null | undefined): void {
  try {
    if (!analyticsDistinctId(distinctId)) return;
    if (!shouldEnablePosthog()) return;
    if (typeof window !== 'undefined' && isPosthogExcludedPath(window.location.pathname)) return;
    void getPosthogBrowser()
      .then((posthog) => {
        syncPosthogIdentity(posthog, distinctId);
      })
      .catch(() => undefined);
  } catch {
    // ignore
  }
}

export function resetTrustHubUser(): void {
  try {
    if (typeof window !== 'undefined' && isPosthogExcludedPath(window.location.pathname)) {
      peekPosthogBrowser()?.reset();
      return;
    }
    void getPosthogBrowser()
      .then((posthog) => {
        posthog?.reset();
      })
      .catch(() => undefined);
  } catch {
    // ignore
  }
}
