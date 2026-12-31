import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyticsDistinctId,
  isReplayEvent,
  sanitizeAnalyticsPath,
  sanitizeAnalyticsRequestBody,
  sanitizeAnalyticsUrl,
  REPLAY_MASK_TEXT_SELECTOR,
  sanitizeCaptureResult,
  stripElementsChainText,
  suppressExceptionCapture,
} from './privacy';
import {
  isPosthogAdminPath,
  isPosthogAuthPath,
  posthogHonorsPrivacySignals,
  privacySignalBlocksPosthog,
  shouldEnablePosthog,
} from './environment';
import { POSTHOG_INIT_CONFIG } from './posthog-browser';
import { TRUSTHUB_HUB } from './trusthub-events';
import { pageviewDedupeKey, syncPosthogIdentity } from './trusthub';

test('URL sanitizer strips q and other free-text params from page URLs', () => {
  const current = sanitizeAnalyticsUrl(
    'https://www.insurancetrusthub.com/ask?q=who+sells+medicare+in+miami&state=FL&page=2&email=a%40b.c&token=secret',
  );
  assert.equal(current, 'https://www.insurancetrusthub.com/ask?state=FL&page=2');

  const entry = sanitizeAnalyticsUrl(
    'https://www.insurancetrusthub.com/directory?query=sunshine%20agency&keywords=how%20do%20I%20file&state=TX',
  );
  assert.equal(entry, 'https://www.insurancetrusthub.com/directory?state=TX');

  const referrer = sanitizeAnalyticsUrl('https://www.google.com/search?q=insurance+npn+10391484&state=OH');
  assert.equal(referrer, 'https://www.google.com/search?state=OH');

  assert.equal(
    sanitizeAnalyticsPath('/ask?q=secret%20question&state=MA&question=what%20is%20an%20appointment'),
    '/ask?state=MA',
  );
  assert.equal(sanitizeAnalyticsPath('/providers/example-agency'), '/providers/example-agency');
});

test('URL sanitizer drops unstructured free-text values and keeps short structured filters', () => {
  const url = sanitizeAnalyticsUrl(
    'https://www.insurancetrusthub.com/directory?specialty=Health&requestedPlace=Miami%20Beach&note=call%20me&zip=33101',
  );
  assert.equal(url, 'https://www.insurancetrusthub.com/directory?specialty=Health&zip=33101');
  assert.equal(sanitizeAnalyticsUrl('not a url ???'), 'not a url ');
});

test('before_send sanitizes URL properties and keeps the PostHog token', () => {
  const event = sanitizeCaptureResult({
    event: '$pageview',
    properties: {
      token: 'phc_public',
      distinct_id: 'anon',
      q: 'raw search text',
      query: 'also raw',
      $current_url: 'https://www.insurancetrusthub.com/ask?q=licensed%20agencies&state=FL',
      $session_entry_url: 'https://www.insurancetrusthub.com/ask?question=what%20is%20NPN',
      $referrer: 'https://example.com/?q=secret',
      $pathname: '/ask?q=secret&state=FL',
      $title: 'Ask: licensed agencies',
      attr__href: '/ask?q=secret&page=2',
    },
  });

  assert.equal(event?.properties?.token, 'phc_public');
  assert.equal(event?.properties?.distinct_id, 'anon');
  assert.equal(event?.properties?.q, undefined);
  assert.equal(event?.properties?.query, undefined);
  assert.equal(event?.properties?.$current_url, 'https://www.insurancetrusthub.com/ask?state=FL');
  assert.equal(event?.properties?.$session_entry_url, 'https://www.insurancetrusthub.com/ask');
  assert.equal(event?.properties?.$referrer, 'https://example.com/');
  assert.equal(event?.properties?.$pathname, '/ask?state=FL');
  assert.equal(event?.properties?.$title, 'Insurance Trust Hub');
  assert.equal(event?.properties?.attr__href, 'https://www.insurancetrusthub.com/ask?page=2');
});

test('URL sanitizer does not throw on empty or garbage input', () => {
  assert.equal(sanitizeAnalyticsUrl(undefined), undefined);
  assert.equal(sanitizeAnalyticsUrl(''), undefined);
  assert.doesNotThrow(() => sanitizeCaptureResult(null));
  assert.doesNotThrow(() =>
    sanitizeCaptureResult({
      properties: {
        $current_url: '::::',
        $pathname: '',
        $session_entry_url: null as unknown as string,
      },
    }),
  );
});

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASK = 'does sunshine agency have complaints';

test('autocapture never carries element text or the raw Ask query', () => {
  const event = sanitizeCaptureResult({
    event: '$autocapture',
    properties: {
      token: 'phc_test_token',
      $current_url: `https://www.insurancetrusthub.com/ask?q=${encodeURIComponent(ASK)}&state=FL`,
      $pathname: '/ask',
      $title: `Ask: ${ASK}`,
      $el_text: ASK,
      $elements_chain: `button.chip:text="${ASK}"nth-child="1";a:attr__href="/ask?q=${encodeURIComponent(ASK)}"attr__title="${ASK}"nth-child="2"`,
      $elements: [
        { tag_name: 'button', $el_text: ASK, text: ASK, 'attr__aria-label': ASK, attr__class: 'chip' },
        { tag_name: 'option', $el_text: ASK, attr__value: ASK },
        { tag_name: 'a', attr__href: `/ask?q=${encodeURIComponent(ASK)}&state=FL`, href: `/ask?q=${encodeURIComponent(ASK)}` },
      ],
    },
  });
  assert.ok(event?.properties);
  assert.equal(event.properties.$el_text, undefined);
  assert.equal(event.properties.$title, 'Insurance Trust Hub');
  const serialized = JSON.stringify(event);
  assert.equal(/sunshine|complaints/i.test(serialized), false);
  assert.match(String(event.properties.$elements_chain), /^button\.chip:nth-child="1"/);
});

test('elements chain text stripping handles escaped quotes', () => {
  assert.equal(
    stripElementsChainText('a.x:attr__href="/d"text="a \\"b\\" c"nth-child="2";label:text="s"'),
    'a.x:attr__href="/d"nth-child="2";label:',
  );
});

test('custom search events carry no raw search text', () => {
  const event = sanitizeCaptureResult({
    event: 'search_results_returned',
    properties: { token: 'phc_test_token', hub: 'insurance', surface: 'directory', result_count: 12, q: ASK, query: ASK, search: ASK },
  });
  assert.ok(event?.properties);
  assert.equal(/sunshine/i.test(JSON.stringify(event)), false);
  assert.equal(event.properties.result_count, 12);
});

test('q-only navigations get a new pageview dedupe key (Vercel Agent finding)', () => {
  const a = 'https://www.insurancetrusthub.com/ask?q=first+question&state=FL';
  const b = 'https://www.insurancetrusthub.com/ask?q=second+question&state=FL';
  // Sanitized URLs are identical, which is why deduping on them dropped the pageview.
  assert.equal(sanitizeAnalyticsUrl(a), sanitizeAnalyticsUrl(b));
  assert.notEqual(pageviewDedupeKey('/ask', a), pageviewDedupeKey('/ask', b));
  assert.equal(pageviewDedupeKey('/ask', a), pageviewDedupeKey('/ask', `${a}#results`));
});

test('directory beacon re-reports a new search with the same count and state', () => {
  const source = readFileSync(path.join(HERE, '../../components/analytics/search-results-beacon.tsx'), 'utf8');
  assert.match(source, /useSearchParams\(\)/);
  assert.match(source, /\[surface, resultCount, success, state, capabilityState, searchKey\]/);
  const payload = source.split('captureTrustEvent(TRUSTHUB_EVENTS.SEARCH_RESULTS_RETURNED, {')[1]?.split('});')[0] ?? '';
  assert.ok(payload.includes('result_count'));
  assert.equal(payload.includes('searchKey'), false);
});

test('session recording stays on with Move-matching input masks', () => {
  assert.equal(isReplayEvent('$snapshot'), true);
  assert.equal(isReplayEvent('$pageview'), false);
  assert.equal(POSTHOG_INIT_CONFIG.disable_session_recording, false);
  assert.equal(POSTHOG_INIT_CONFIG.autocapture, true);
  assert.equal(POSTHOG_INIT_CONFIG.person_profiles, 'identified_only');
  assert.equal(POSTHOG_INIT_CONFIG.disable_surveys, true);
  assert.equal(POSTHOG_INIT_CONFIG.session_recording.maskAllInputs, true);
  assert.equal(POSTHOG_INIT_CONFIG.session_recording.maskInputOptions.password, true);
  assert.equal(POSTHOG_INIT_CONFIG.session_recording.maskInputOptions.email, true);
  const source = readFileSync(path.join(HERE, 'posthog-browser.ts'), 'utf8');
  assert.match(source, /disable_session_recording:\s*false/);
  assert.match(source, /maskAllInputs:\s*true/);
  assert.match(source, /respect_dnt:\s*posthogHonorsPrivacySignals\(\)/);
  assert.match(source, /input\[type="password"\]/);
  assert.match(source, /autocomplete="cc-number"/);
  assert.equal(POSTHOG_INIT_CONFIG.session_recording.maskTextSelector, '*');
  assert.match(source, /maskTextSelector:\s*'\*'/);
});

test('exception properties can still be stripped by the sanitizer', () => {
  const dropped = suppressExceptionCapture({
    event: '$exception',
    properties: {
      $exception_list: [{ type: 'Error', value: 'who sells medicare in miami' }],
      $exception_message: 'who sells medicare in miami',
    },
  });
  assert.equal(dropped, null);

  const pageview = suppressExceptionCapture({
    event: '$pageview',
    properties: { $pathname: '/privacy', $exception_list: [{ type: 'Error' }] },
  });
  assert.equal(pageview?.event, '$pageview');
  assert.equal(pageview?.properties && '$exception_list' in pageview.properties, false);
});

test('GPC and DNT are ignored unless the Founder sets honor', () => {
  const signals = process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS;
  try {
    delete process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS;
    assert.equal(posthogHonorsPrivacySignals(), false);
    assert.equal(privacySignalBlocksPosthog({ gpc: true, dnt: '1' }), false);
    process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS = 'honor ';
    assert.equal(posthogHonorsPrivacySignals(), false);
    process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS = 'honor';
    assert.equal(privacySignalBlocksPosthog({ gpc: true, dnt: null }), true);
    assert.equal(privacySignalBlocksPosthog({ gpc: false, dnt: '1' }), true);
    assert.equal(privacySignalBlocksPosthog({ gpc: false, dnt: 'yes' }), true);
    assert.equal(privacySignalBlocksPosthog({ gpc: false, dnt: '0' }), false);
  } finally {
    if (signals === undefined) delete process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS;
    else process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS = signals;
  }
});

test('identify, pageview, and custom event payloads drop email, search, and auth fields', () => {
  const secret = 'who sells medicare in miami';
  const email = 'person@example.com';
  const identify = sanitizeCaptureResult({
    event: '$identify',
    properties: {
      distinct_id: email,
      email,
      $email: email,
      password: 'hunter2-secret',
      access_token: 'auth-secret-value',
      otp: '998877',
      q: secret,
      search: secret,
      $ip: '203.0.113.10',
      $current_url: `https://www.insurancetrusthub.com/ask?q=${encodeURIComponent(secret)}&access_token=abc&email=${encodeURIComponent(email)}&state=FL`,
      $set: { email, name: 'Pat Example', search: secret },
    },
    $set: { email, password: 'hunter2-secret', search: secret },
  });
  const identifyJson = JSON.stringify(identify);
  assert.equal(identifyJson.includes(email), false);
  assert.equal(identifyJson.includes(secret), false);
  assert.equal(identifyJson.includes('hunter2-secret'), false);
  assert.equal(identifyJson.includes('auth-secret-value'), false);
  assert.equal(identifyJson.includes('998877'), false);
  assert.equal(identifyJson.includes('203.0.113.10'), false);
  assert.equal(identify?.properties?.$geoip_disable, true);
  assert.equal(identify?.properties?.$ip, undefined);
  assert.match(String(identify?.properties?.$current_url), /state=FL/);
  assert.equal(String(identify?.properties?.$current_url).includes('q='), false);

  const pageview = sanitizeCaptureResult(
    suppressExceptionCapture({
      event: '$pageview',
      properties: {
        $current_url: `https://www.insurancetrusthub.com/search?q=${encodeURIComponent(secret)}&email=${encodeURIComponent(email)}&state=FL`,
        $exception_message: secret,
        $exception_list: [{ type: 'Error', value: secret }],
      },
    }),
  );
  const pageJson = JSON.stringify(pageview);
  assert.equal(pageview?.event, '$pageview');
  assert.equal(pageJson.includes(secret), false);
  assert.equal(pageJson.includes(email), false);
  assert.equal(pageview?.properties?.$geoip_disable, true);

  const custom = sanitizeCaptureResult({
    event: 'search_submitted',
    properties: {
      surface: 'ask_form',
      success: true,
      stateCode: 'FL',
      query: secret,
      email,
      password: 'hunter2-secret',
    },
  });
  assert.equal(custom?.properties?.surface, 'ask_form');
  assert.equal(custom?.properties?.success, true);
  assert.equal(custom?.properties?.stateCode, 'FL');
  const customJson = JSON.stringify(custom);
  assert.equal(customJson.includes(secret), false);
  assert.equal(customJson.includes(email), false);
  assert.equal(customJson.includes('hunter2-secret'), false);
});

test('short authentication codes are stripped from the current url', () => {
  const cleaned = sanitizeAnalyticsUrl(
    'https://www.insurancetrusthub.com/auth/callback?code=ab&state=FL',
  );
  assert.ok(cleaned);
  const url = new URL(cleaned);
  assert.equal(url.searchParams.has('code'), false);
  assert.equal(url.searchParams.get('state'), 'FL');
  assert.equal(cleaned.includes('code='), false);

  const event = sanitizeCaptureResult({
    event: '$pageview',
    properties: {
      $current_url: 'https://www.insurancetrusthub.com/auth/callback?code=xy&state=FL',
    },
  });
  const current = String(event?.properties?.$current_url);
  assert.equal(current.includes('code='), false);
  assert.match(current, /state=FL/);
  assert.equal(event?.properties?.$geoip_disable, true);
});

test('production key plus host enable PostHog without an activation latch', () => {
  const saved = {
    key: process.env.NEXT_PUBLIC_POSTHOG_KEY,
    host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
    activation: process.env.NEXT_PUBLIC_POSTHOG_ACTIVATION,
    vercel: process.env.VERCEL_ENV,
    next: process.env.NEXT_PUBLIC_VERCEL_ENV,
    signals: process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS,
  };
  try {
    delete process.env.NEXT_PUBLIC_POSTHOG_ACTIVATION;
    delete process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS;
    process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test';
    process.env.NEXT_PUBLIC_POSTHOG_HOST = 'https://collector.invalid';
    process.env.NEXT_PUBLIC_VERCEL_ENV = 'preview';
    assert.equal(shouldEnablePosthog(), false);
    process.env.NEXT_PUBLIC_VERCEL_ENV = 'production';
    delete process.env.NEXT_PUBLIC_POSTHOG_HOST;
    assert.equal(shouldEnablePosthog(), false);
    process.env.NEXT_PUBLIC_POSTHOG_HOST = 'https://collector.invalid';
    delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
    assert.equal(shouldEnablePosthog(), false);
    process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test';
    process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN = 'phc_legacy';
    assert.equal(shouldEnablePosthog(), true);
  } finally {
    delete process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
    for (const [name, value] of [
      ['NEXT_PUBLIC_POSTHOG_KEY', saved.key],
      ['NEXT_PUBLIC_POSTHOG_HOST', saved.host],
      ['NEXT_PUBLIC_POSTHOG_ACTIVATION', saved.activation],
      ['VERCEL_ENV', saved.vercel],
      ['NEXT_PUBLIC_VERCEL_ENV', saved.next],
      ['NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS', saved.signals],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('hub super property is insurance and identify uses an opaque id only', () => {
  assert.equal(TRUSTHUB_HUB, 'insurance');
  const accountId = '11111111-1111-4111-8111-111111111111';
  const calls: string[] = [];
  let identified = false;
  const client = {
    identify(id: string, props?: Record<string, string>) {
      identified = true;
      calls.push(`identify:${id}:${JSON.stringify(props)}`);
    },
    reset() {
      identified = false;
      calls.push('reset');
    },
    _isIdentified() {
      return identified;
    },
  };
  assert.equal(syncPosthogIdentity(client, accountId), 'identified');
  assert.deepEqual(calls, [`identify:${accountId}:${JSON.stringify({ hub: 'insurance' })}`]);
  assert.equal(syncPosthogIdentity(client, null), 'reset');
  assert.equal(syncPosthogIdentity(client, null), 'skipped');
  assert.equal(syncPosthogIdentity(client, 'person@example.com'), 'skipped');
  assert.equal(analyticsDistinctId('person@example.com'), null);
  assert.equal(analyticsDistinctId(accountId), accountId);
});

test('admin and auth callback paths are excluded', () => {
  assert.equal(isPosthogAdminPath('/admin'), true);
  assert.equal(isPosthogAdminPath('/admin/users'), true);
  assert.equal(isPosthogAdminPath('/administrator'), false);
  assert.equal(isPosthogAuthPath('/auth/callback'), true);
  assert.equal(isPosthogAuthPath('/auth/confirm'), true);
  assert.equal(isPosthogAuthPath('/auth/network-handoff'), true);
  assert.equal(isPosthogAuthPath('/api/auth/magic-link'), true);
  assert.equal(isPosthogAuthPath('/api/specialist-identity/consume'), true);
  assert.equal(isPosthogAuthPath('/my-insurance'), false);
  const source = readFileSync(path.join(HERE, '../../app/api/analytics/identity/route.ts'), 'utf8');
  assert.match(source, /Cache-Control': 'no-store'/);
  assert.match(source, /analyticsDistinctId/);
  const privacy = readFileSync(path.join(HERE, '../../app/privacy/page.tsx'), 'utf8');
  assert.match(privacy, /session recording/i);
  assert.match(privacy, /opaque account identifier/);
  assert.match(privacy, /Do Not Track and Global Privacy\s+Control are ignored/);
  assert.equal(privacy.includes('A project key alone does not start tracking'), false);
});

test('sdk privacy 002 strips auth properties, adversarial urls, and private attributes', () => {
  const urls = [
    'https://qa.invalid/?state=qa%40example.invalid',
    'https://qa.invalid/?state=qa%2540example.invalid',
    'https://qa.invalid/?custom=qa%40example.invalid',
    'https://qa.invalid/?custom=%E0%A4%A',
    'https://qa.invalid/?auth_code=123456',
    'https://qa.invalid/?redirect_uri=https%3A%2F%2Ftarget.invalid%2F%3Fcode%3D123456',
    'https://qa.invalid/search/qa%40example.invalid',
    'https://qa.invalid/auth/callback?code=ab&state=FL',
  ];
  for (const input of urls) {
    const output = sanitizeAnalyticsUrl(input) || '';
    assert.doesNotThrow(() => decodeURIComponent(output), input);
    assert.equal(decodeURIComponent(output).includes('qa@example'), false, input);
    assert.equal(decodeURIComponent(output).includes('123456'), false, input);
    assert.equal(output.includes('%E0%A4%A'), false, input);
  }
  assert.match(sanitizeAnalyticsUrl('https://qa.invalid/auth/callback?code=ab&state=FL') || '', /state=FL/);

  const event = sanitizeCaptureResult({
    event: '$autocapture',
    properties: {
      code: '123456',
      auth_code: '654321',
      stateCode: 'FL',
      $elements_chain: 'button:attr__data-note="PRIVATE_NOTE"attr__id="safe"attr_id="safe"',
      $elements: [{ tag_name: 'button', 'attr__data-note': 'PRIVATE_NOTE', attr__id: 'safe', attr_id: 'safe' }],
    },
  });
  const json = JSON.stringify(event);
  assert.equal(json.includes('123456'), false);
  assert.equal(json.includes('654321'), false);
  assert.equal(json.includes('PRIVATE_'), false);
  assert.equal(event?.properties?.stateCode, 'FL');
  assert.equal(event?.properties?.$geoip_disable, true);
});

test('sdk privacy 003 strips encoded urls and nested flag fields', () => {
  const urls = [
    'https://qa.invalid/search?%2571=eldercare-sensitive-query',
    'https://qa.invalid/search?redirect_uri=https%3A%2F%2Ftarget.invalid%2F%3FauthCode%3DAuthZ9x7',
    'https://qa.invalid/search?%2570assword=PwdZ9x7',
    'https://qa.invalid/search?searchTerm=eldercare-sensitive-query',
    'https://qa.invalid/search#access_token=AuthZ9x7',
  ];
  for (const input of urls) {
    const output = sanitizeAnalyticsUrl(input) || '';
    assert.equal(/eldercare-sensitive-query|AuthZ9x7|PwdZ9x7/.test(output), false, input);
  }
  assert.match(sanitizeAnalyticsUrl('https://qa.invalid/auth/callback?code=ab&state=FL') || '', /state=FL/);
  const body = sanitizeAnalyticsRequestBody(
    JSON.stringify({
      token: 'phc_test',
      distinct_id: 'visitor',
      person_properties: {
        query: 'eldercare-sensitive-query',
        question: 'family-sensitive-question',
        search: 'treatment-sensitive-search',
        token: 'AuthZ9x7',
        password: 'PwdZ9x7',
        email: 'alex@example.invalid',
        $lib: 'web',
      },
    }),
  );
  assert.ok(body);
  assert.match(body, /phc_test/);
  assert.match(body, /"\$lib":"web"/);
  assert.equal(
    /eldercare-sensitive-query|family-sensitive-question|treatment-sensitive-search|AuthZ9x7|PwdZ9x7|alex@/.test(body),
    false,
  );
});

test('transport guard keeps posthog-js distinct_id and token inside event properties', () => {
  const distinctId = '11111111-1111-4111-8111-111111111111';
  const token = 'phc_test_project';
  const deviceId = '22222222-2222-4222-8222-222222222222';
  const sessionId = '33333333-3333-4333-8333-333333333333';
  const windowId = '44444444-4444-4444-8444-444444444444';
  const insertId = '55555555-5555-4555-8555-555555555555';
  const sentAt = '2026-12-31T15:04:05.000Z';
  const body = sanitizeAnalyticsRequestBody(
    JSON.stringify({
      api_key: token,
      batch: [
        {
          event: '$pageview',
          timestamp: sentAt,
          properties: {
            distinct_id: distinctId,
            token,
            api_key: token,
            $device_id: deviceId,
            $session_id: sessionId,
            $window_id: windowId,
            $insert_id: insertId,
            $lib: 'web',
            $lib_version: '1.234.0',
            $time: 1767193445000,
            $sent_at: sentAt,
            timestamp: sentAt,
            uuid: insertId,
            offset: 0,
            $current_url: 'https://www.insurancetrusthub.com/ask?q=atorvastatin+20&code=abc123&state=FL',
            $pathname: '/ask',
            email: 'person@example.com',
            display_name: 'person@example.com',
            q: 'raw medicare search',
            note: 'PRIVATE_PLAN_NOTE',
            $set: { token: 'AuthZ9x7', email: 'nested@example.com' },
          },
        },
      ],
    }),
  );
  assert.ok(body);
  const parsed = JSON.parse(body) as {
    batch: Array<{ properties: Record<string, unknown> }>;
  };
  const properties = parsed.batch[0]?.properties;
  assert.ok(properties);
  assert.equal(properties.distinct_id, distinctId);
  assert.equal(properties.token, token);
  assert.equal(properties.api_key, token);
  assert.equal(properties.$device_id, deviceId);
  assert.equal(properties.$session_id, sessionId);
  assert.equal(properties.$window_id, windowId);
  assert.equal(properties.$insert_id, insertId);
  assert.equal(properties.$lib, 'web');
  assert.equal(properties.$lib_version, '1.234.0');
  assert.equal(properties.$time, 1767193445000);
  assert.equal(properties.$sent_at, sentAt);
  assert.equal(properties.timestamp, sentAt);
  assert.equal(properties.uuid, insertId);
  assert.equal(properties.offset, 0);
  assert.equal(properties.$current_url, 'https://www.insurancetrusthub.com/ask?state=FL');
  assert.equal(properties.$pathname, 'https://www.insurancetrusthub.com/ask');
  assert.equal(properties.email, undefined);
  assert.equal(properties.display_name, '');
  assert.equal(properties.q, undefined);
  assert.equal(properties.note, undefined);
  assert.equal(JSON.stringify(properties.$set).includes('AuthZ9x7'), false);
  assert.equal(/person@example\.com|nested@example\.com|PRIVATE_|atorvastatin|abc123|AuthZ9x7|raw medicare/.test(body), false);
});

test('replay snapshot masks medication and plan text inside My Insurance containers', () => {
  assert.equal(POSTHOG_INIT_CONFIG.disable_session_recording, false);
  assert.equal(POSTHOG_INIT_CONFIG.autocapture, true);
  assert.equal(POSTHOG_INIT_CONFIG.session_recording.maskTextSelector, REPLAY_MASK_TEXT_SELECTOR);

  const read = (rel: string) => readFileSync(path.join(HERE, rel), 'utf8');
  const basket = read('../../components/tools/prescription-drug-basket.tsx');
  const wallet = read('../../components/my-insurance/research-wallet-panel.tsx');
  const plans = read('../../components/my-insurance/plans-library.tsx');
  const dashboard = read('../../components/my-insurance/my-insurance-dashboard.tsx');
  const coverage = read('../../components/my-insurance/coverage-report.tsx');
  const guest = read('../../components/my-insurance/guest-insurance-hq.tsx');
  const setup = read('../../components/my-insurance/guided-plan-setup.tsx');

  assert.match(basket, /<ul\b[^>]*aria-label="Prescription medications"[^>]*data-ph-mask/);
  assert.match(basket, /Quick-add common medications[\s\S]{0,500}data-ph-mask/);
  assert.match(wallet, /Saved plans[\s\S]{0,700}data-ph-mask[\s\S]{0,900}\{p\.name\}/);
  assert.match(wallet, /Doctors \/ facilities[\s\S]{0,700}data-ph-mask[\s\S]{0,900}\{d\.name\}/);
  assert.match(wallet, /Prescriptions[\s\S]{0,700}data-ph-mask[\s\S]{0,900}\{d\.name\}/);
  assert.match(wallet, /Market &amp; notes[\s\S]{0,900}data-ph-mask[\s\S]{0,1600}wallet\.notes/);
  assert.match(plans, /<Card\b[^>]*data-ph-mask[\s\S]{0,4000}\{plan\.label\}/);
  assert.match(dashboard, /data-ph-mask[\s\S]{0,400}\{user\.email\}/);
  assert.match(dashboard, /<ul\b[^>]*data-ph-mask[\s\S]{0,1200}\{item\.name\}/);
  assert.match(coverage, /<h1\b[^>]*data-ph-mask[\s\S]{0,300}\{plan\.label\}/);
  assert.match(coverage, /<section\b[^>]*data-ph-mask[\s\S]{0,800}\{plan\.label\}/);
  assert.match(guest, /data-ph-mask[\s\S]{0,600}\{plan\?\.label/);
  assert.match(guest, /<select\b[^>]*data-ph-mask[\s\S]{0,800}\{p\.label\}/);
  assert.match(setup, /data-ph-mask[\s\S]{0,1200}suggestedLabel/);
  assert.match(setup, /<dl\b[^>]*data-ph-mask[\s\S]{0,1200}notes\.trim\(\)/);

  const medication = 'Atorvastatin 20 mg';
  const planLabel = 'Mom Medicare Advantage plan';
  let nextId = 1;
  const text = (value: string) => ({ type: 3, id: nextId++, textContent: value });
  const el = (tag: string, attributes: Record<string, string>, children: unknown[]) => ({
    type: 2,
    id: nextId++,
    tagName: tag,
    attributes,
    childNodes: children,
  });
  const snapshot = {
    type: 2,
    data: {
      node: el('div', {}, [
        text('Your prescription list'),
        el('ul', { 'data-ph-mask': '', 'aria-label': 'Prescription medications' }, [
          el('li', {}, [
            text(medication),
            el('button', { 'aria-label': `Edit ${medication}` }, [text('Edit')]),
          ]),
        ]),
        el('div', { 'data-ph-mask': '' }, [
          text(planLabel),
          text('Dr. Ada Lovelace'),
          text('ada@example.com'),
        ]),
      ]),
      initialOffset: { top: 0, left: 0 },
    },
  };

  assert.match(JSON.stringify(snapshot), /Atorvastatin 20 mg/);
  assert.match(JSON.stringify(snapshot), /Mom Medicare Advantage plan/);

  const event = sanitizeCaptureResult({
    event: '$snapshot',
    properties: {
      distinct_id: '11111111-1111-4111-8111-111111111111',
      $pathname: '/my-insurance',
      $current_url: 'https://www.insurancetrusthub.com/my-insurance',
      $snapshot_data: snapshot,
    },
  });
  const body = JSON.stringify(event);
  assert.equal(body.includes(medication), false);
  assert.equal(body.includes(planLabel), false);
  assert.equal(body.includes('Dr. Ada Lovelace'), false);
  assert.equal(body.includes('ada@example.com'), false);
  assert.equal(body.includes('Your prescription list'), false);
  assert.equal(event?.event, '$snapshot');
});

test('replay page changes after load mask drug status and plan toasts', () => {
  assert.equal(POSTHOG_INIT_CONFIG.session_recording.maskTextSelector, '*');
  assert.equal(POSTHOG_INIT_CONFIG.session_recording.maskAllInputs, true);
  const status = 'Added Atorvastatin 20 mg to your list';
  const toast = 'Active plan: Mom Medicare Advantage plan';
  const snapshot = {
    type: 3,
    data: {
      source: 0,
      texts: [],
      attributes: [],
      removes: [],
      adds: [
        {
          parentId: 4,
          nextId: null,
          node: { type: 3, id: 51, textContent: status },
        },
        {
          parentId: 1,
          nextId: null,
          node: {
            type: 2,
            id: 60,
            tagName: 'div',
            attributes: { class: 'toaster', role: 'status' },
            childNodes: [{ type: 3, id: 61, textContent: toast }],
          },
        },
      ],
    },
  };

  assert.match(JSON.stringify(snapshot), /Atorvastatin 20 mg/);
  assert.match(JSON.stringify(snapshot), /Mom Medicare Advantage plan/);

  const event = sanitizeCaptureResult({
    event: '$snapshot',
    properties: {
      distinct_id: '11111111-1111-4111-8111-111111111111',
      $pathname: '/tools/prescription-drug-list',
      $current_url: 'https://www.insurancetrusthub.com/tools/prescription-drug-list',
      $snapshot_data: snapshot,
    },
  });
  const body = JSON.stringify(event);
  assert.equal(body.includes(status), false);
  assert.equal(body.includes(toast), false);
  assert.equal(body.includes('Atorvastatin 20 mg'), false);
  assert.equal(body.includes('Mom Medicare Advantage plan'), false);
  assert.equal(event?.event, '$snapshot');
});
