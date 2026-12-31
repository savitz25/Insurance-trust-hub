'use client';

import { Suspense, useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  isPosthogExcludedPath,
  setRuntimeAnalyticsEnvironment,
  shouldEnablePosthog,
} from '@/lib/analytics/environment';
import { boundedToken, stateCode } from '@/lib/analytics/privacy';
import { getPosthogBrowser, peekPosthogBrowser } from '@/lib/analytics/posthog-browser';
import { captureSanitizedPageview, captureTrustEvent, syncPosthogIdentity } from '@/lib/analytics/trusthub';
import { TRUSTHUB_EVENTS } from '@/lib/analytics/trusthub-events';

const CLICK_EVENTS = new Set<string>([
  TRUSTHUB_EVENTS.SEARCH_SUBMITTED,
  TRUSTHUB_EVENTS.SEARCH_RESULT_OPENED,
  TRUSTHUB_EVENTS.CLAIM_STARTED,
  TRUSTHUB_EVENTS.SPECIALIST_HANDOFF_STARTED,
]);

function PosthogPageviews() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastPath = useRef<string>('');

  useEffect(() => {
    if (!shouldEnablePosthog()) return;
    const path = pathname || '/';
    if (isPosthogExcludedPath(path)) return;
    void getPosthogBrowser()
      .then((posthog) => {
        if (!posthog) return;
        if (lastPath.current === path) return;
        lastPath.current = path;
        captureSanitizedPageview(path, window.location.href);
      })
      .catch(() => undefined);
  }, [pathname, searchParams]);

  return null;
}

function PosthogIdentity() {
  const pathname = usePathname();
  const excluded = isPosthogExcludedPath(pathname);
  useEffect(() => {
    if (!shouldEnablePosthog() || excluded) return;
    let cancelled = false;
    const pull = () => {
      void fetch('/api/analytics/identity', { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : { distinctId: null }))
        .then((body: { distinctId?: string | null }) => {
          if (cancelled) return;
          return getPosthogBrowser().then((client) => {
            if (cancelled) return;
            syncPosthogIdentity(client, body.distinctId ?? null);
          });
        })
        .catch(() => undefined);
    };
    pull();
    window.addEventListener('focus', pull);
    window.addEventListener('pageshow', pull);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', pull);
      window.removeEventListener('pageshow', pull);
    };
  }, [excluded]);
  return null;
}

function PosthogAdminGuard() {
  const pathname = usePathname();
  const excluded = isPosthogExcludedPath(pathname);

  useEffect(() => {
    if (!shouldEnablePosthog()) return;
    if (excluded) {
      peekPosthogBrowser()?.stopSessionRecording();
      return;
    }
    let cancelled = false;
    void getPosthogBrowser()
      .then((client) => {
        if (cancelled || !client) return;
        if (isPosthogExcludedPath(window.location.pathname)) {
          client.stopSessionRecording();
          return;
        }
        client.startSessionRecording();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [excluded]);

  return null;
}

function PosthogClickEvents() {
  useEffect(() => {
    if (!shouldEnablePosthog()) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-ph-event]') : null;
      const name = target?.dataset.phEvent;
      if (!target || !name || !CLICK_EVENTS.has(name)) return;
      captureTrustEvent(
        name,
        {
          surface: boundedToken(target.dataset.phSurface),
          state: stateCode(target.dataset.phState),
          specialist_hub: boundedToken(target.dataset.phSpecialistHub),
          capability_state: boundedToken(target.dataset.phCapabilityState),
          success: true,
        },
        { sendBeforeUnload: true },
      );
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);
  return null;
}

export function PosthogRoot({ environment }: { environment?: string }) {
  setRuntimeAnalyticsEnvironment(environment);
  useEffect(() => {
    setRuntimeAnalyticsEnvironment(environment);
    if (!shouldEnablePosthog()) return;
    void getPosthogBrowser().catch(() => undefined);
  }, [environment]);

  return (
    <Suspense fallback={null}>
      <PosthogAdminGuard />
      <PosthogPageviews />
      <PosthogIdentity />
      <PosthogClickEvents />
    </Suspense>
  );
}
