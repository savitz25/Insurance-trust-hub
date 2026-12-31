'use client';

import type { PostHog } from 'posthog-js';
import {
  analyticsEnvironment,
  isPosthogExcludedPath,
  posthogHonorsPrivacySignals,
  posthogHost,
  posthogProjectToken,
  shouldEnablePosthog,
} from './environment';
import { createPosthogClientGate } from './posthog-gate';
import { installAnalyticsTransportGuard, sanitizeCaptureResult } from './privacy';
import { TRUSTHUB_HUB } from './trusthub-events';

/**
 * Live collection matching Move PR #282. No consent popup and no survey popup.
 * Page views are sent by PosthogPageviews on App Router pathname changes,
 * so capture_pageview stays false and URLs are sanitized once.
 * Session recording stays on. maskAllInputs covers typed fields. Password,
 * file, hidden, and payment-style inputs are blocked.
 */
export const POSTHOG_INIT_CONFIG = {
  person_profiles: 'identified_only',
  capture_pageview: false,
  capture_pageleave: true,
  persistence: 'localStorage+cookie',
  autocapture: true,
  disable_session_recording: false,
  disable_surveys: true,
  session_recording: {
    maskAllInputs: true,
    maskInputOptions: {
      password: true,
      email: true,
      text: true,
      tel: true,
      search: true,
      number: true,
      url: true,
      textarea: true,
    },
    maskTextSelector:
      'input, textarea, [contenteditable], [data-ph-mask], .ph-no-capture, [data-private-note], a[href^="mailto:"], form[action*="claim"], form[action*="my-insurance"]',
    blockSelector:
      'input[type="password"], input[type="file"], input[type="hidden"], input[autocomplete="cc-number"], input[autocomplete="cc-csc"], input[autocomplete="cc-exp"], input[name*="card"], input[name*="cvv"], input[name*="cvc"]',
  },
} as const;

async function loadPosthog(): Promise<PostHog | null> {
  const token = posthogProjectToken();
  if (!token) return null;
  installAnalyticsTransportGuard();
  const posthog = (await import('posthog-js')).default;
  posthog.init(token, {
    ...POSTHOG_INIT_CONFIG,
    api_host: posthogHost(),
    respect_dnt: posthogHonorsPrivacySignals(),
    before_send: (event) => {
      if (typeof window !== 'undefined' && isPosthogExcludedPath(window.location.pathname)) return null;
      return sanitizeCaptureResult(event);
    },
    loaded: (instance) => {
      instance.register({
        hub: TRUSTHUB_HUB,
        environment: analyticsEnvironment(),
      });
      if (isPosthogExcludedPath(window.location.pathname)) instance.stopSessionRecording();
    },
  });
  return posthog;
}

const gate = createPosthogClientGate<PostHog>(loadPosthog);

/** Already loaded client, if any. Does not initialize PostHog. */
export function peekPosthogBrowser(): PostHog | null {
  if (typeof window === 'undefined') return null;
  return gate.peek();
}

export async function getPosthogBrowser(): Promise<PostHog | null> {
  try {
    if (typeof window === 'undefined') return null;
    if (!shouldEnablePosthog()) return null;
    if (isPosthogExcludedPath(window.location.pathname)) return null;
    return await gate.get();
  } catch {
    return null;
  }
}
