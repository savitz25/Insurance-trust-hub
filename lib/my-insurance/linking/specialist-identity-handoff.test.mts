import assert from "node:assert/strict";
import { createHash, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { getMiddlewareMatchers } = require("next/dist/build/analysis/get-page-static-info.js") as {
  getMiddlewareMatchers: (
    matchers: string[],
    nextConfig: Record<string, unknown>,
  ) => Array<{ regexp: string }>;
};

import { HANDOFF_ERROR_COPY, handoffErrorCopy } from "./handoff-error-copy.ts";
import {
  PRODUCTION_ASK_ISSUER,
  PRODUCTION_INSURANCE_AUDIENCE,
  type ProductionConsumePorts,
} from "./specialist-identity-production.ts";
import {
  executeSpecialistRevocationFromRequest,
  productionRevokeVerifier,
  type RevocationPorts,
} from "./specialist-revocation.ts";
import type { ConsumeSessionIssuePorts } from "./specialist-identity-session.ts";
import {
  ASK_HANDOFF_ORIGIN,
  ASK_MINT_URL,
  HANDOFF_NONCE_COOKIE,
  arriveSpecialistHandoff,
  beginSpecialistHandoff,
  handoffNonceHash,
} from "./specialist-identity-handoff.ts";

const NOW = 1_700_000_000_000;
const NONCE = "insurance-one-click-nonce-value-0001";
const INSURANCE_USER = "22222222-2222-4222-8222-222222222222";
const AUTH_COOKIE = "sb-gojyhmbojbwbpiamoktq-auth-token";

function pair() {
  const generated = generateKeyPairSync("ed25519");
  return {
    privatePkcs8: generated.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
    publicSpki: generated.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
  };
}

function signBody(privatePkcs8: string, body: string) {
  const key = createPrivateKey({ key: Buffer.from(privatePkcs8, "base64"), format: "der", type: "pkcs8" });
  return sign(null, Buffer.from(body), key).toString("base64");
}

function continueAssertion(
  privatePkcs8: string,
  nonce: string,
  overrides: Record<string, unknown> = {},
) {
  const claims = {
    aud: PRODUCTION_INSURANCE_AUDIENCE,
    centralExp: NOW + 60 * 60 * 1000,
    contract: "mth-specialist-identity/1",
    email: "person@example.com",
    emailVerified: true,
    exp: NOW + 60_000,
    iat: NOW,
    iss: PRODUCTION_ASK_ISSUER,
    jti: "jti-insurance-one-click",
    keyId: "mth-specialist-identity/1",
    nonceHash: createHash("sha256").update(nonce).digest("hex"),
    purpose: "insurance.workspace:continue",
    sub: "ask-subject",
    unlink: false,
    ...overrides,
  };
  const assertion = JSON.stringify(claims);
  return { assertion, signature: signBody(privatePkcs8, assertion), claims };
}

function enabled(publicSpki: string, extra: Record<string, string | undefined> = {}) {
  const env: Record<string, string | undefined> = {
    INSURANCE_ASK_ONE_CLICK_ENABLED: "true",
    INSURANCE_SPECIALIST_HANDOFF_ENABLED: "true",
    MTH_SPECIALIST_IDENTITY_VERIFY_KEY: publicSpki,
    ...extra,
  };
  return env;
}

function ports(): ProductionConsumePorts & { seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    async tombstoneDecision() {
      return "clear";
    },
    async linkRevocation() {
      return "clear";
    },
    async matchingInsuranceAccount() {
      return "absent";
    },
    async provisionFirstAccount() {
      return "ready";
    },
    async consumeJti(_askSub: string, jti: string) {
      if (seen.includes(jti)) return "replay";
      seen.push(jti);
      return "new";
    },
  };
}

function sessionPorts(): ConsumeSessionIssuePorts {
  return {
    async loadActiveLink() {
      return {
        ok: true,
        link: {
          insuranceUserId: INSURANCE_USER,
          sessionGeneration: 0,
          appMetadata: { session_generation: 0 },
        },
      };
    },
    async writeAppMetadata() {
      return "ok";
    },
    async mintAndVerify(input) {
      return {
        ok: true,
        cookies: [{ name: AUTH_COOKIE, value: "signed-jwt" }],
        userId: input.insuranceUserId,
        sessionGeneration: input.sessionGeneration,
      };
    },
  };
}

function arriveRequest(input: {
  assertion: string;
  signature?: string;
  nonce: string;
  cookie?: string | null;
  origin?: string | null;
  wrapped?: boolean;
}) {
  const headers = new Headers({ "content-type": "application/x-www-form-urlencoded" });
  if (input.origin !== null) headers.set("origin", input.origin ?? ASK_HANDOFF_ORIGIN);
  if (input.cookie) headers.set("cookie", `${HANDOFF_NONCE_COOKIE}=${input.cookie}`);
  const assertion = input.wrapped
    ? JSON.stringify({ assertion: input.assertion, signature: input.signature })
    : input.assertion;
  const body = new URLSearchParams({ assertion, nonce: input.nonce });
  if (!input.wrapped && input.signature) body.set("signature", input.signature);
  return new Request("https://www.insurancetrusthub.com/api/specialist-identity/arrive", {
    method: "POST",
    headers,
    body,
  });
}

function sessionCookie(cookies: Array<{ name: string }>) {
  return cookies.find((cookie) => cookie.name === AUTH_COOKIE);
}

test("begin stays closed unless the one-click flag is exactly true and the verify key is valid", () => {
  const keys = pair();
  const beginUrl = "https://www.insurancetrusthub.com/api/specialist-identity/begin?return=ask";
  for (const flag of [undefined, "TRUE", "1", "false"] as const) {
    const env = enabled(keys.publicSpki);
    if (flag === undefined) delete env.INSURANCE_ASK_ONE_CLICK_ENABLED;
    else env.INSURANCE_ASK_ONE_CLICK_ENABLED = flag;
    const closed = beginSpecialistHandoff({ requestUrl: beginUrl, env, nonce: NONCE });
    assert.equal(closed.status, 303);
    assert.match(closed.location, /\/my-insurance\/handoff-error\?reason=linking_disabled/);
    assert.equal(closed.cookies.length, 0);
    assert.equal(closed.location.includes("specialist-continue/mint"), false);
  }

  for (const verifyKey of [undefined, "", "   ", "not-a-key"] as const) {
    const env = enabled("");
    if (verifyKey === undefined) delete env.MTH_SPECIALIST_IDENTITY_VERIFY_KEY;
    else env.MTH_SPECIALIST_IDENTITY_VERIFY_KEY = verifyKey;
    const refused = beginSpecialistHandoff({ requestUrl: beginUrl, env, nonce: NONCE });
    assert.match(refused.location, /reason=linking_unconfigured/);
    assert.equal(refused.cookies.length, 0);
  }

  const linkingOff = beginSpecialistHandoff({
    requestUrl: beginUrl,
    env: enabled(keys.publicSpki, { INSURANCE_SPECIALIST_HANDOFF_ENABLED: undefined }),
    nonce: NONCE,
  });
  assert.match(linkingOff.location, /reason=linking_disabled/);
  assert.equal(linkingOff.cookies.length, 0);

  const wrongReturn = beginSpecialistHandoff({
    requestUrl: "https://www.insurancetrusthub.com/api/specialist-identity/begin",
    env: enabled(keys.publicSpki),
    nonce: NONCE,
  });
  assert.match(wrongReturn.location, /reason=claims_rejected/);
  assert.equal(wrongReturn.cookies.length, 0);
});

test("begin stores only the nonce hash and sends the raw nonce to Ask", () => {
  const keys = pair();
  const started = beginSpecialistHandoff({
    requestUrl: "https://www.insurancetrusthub.com/api/specialist-identity/begin?return=ask",
    env: enabled(keys.publicSpki),
    nonce: NONCE,
  });
  const mint = new URL(started.location);
  assert.equal(`${mint.origin}${mint.pathname}`, ASK_MINT_URL);
  assert.equal(mint.searchParams.get("hub"), "insurance");
  assert.equal(mint.searchParams.get("nonce"), NONCE);
  assert.equal(started.cookies.length, 1);
  assert.equal(started.cookies[0]?.name, HANDOFF_NONCE_COOKIE);
  assert.equal(started.cookies[0]?.value, handoffNonceHash(NONCE));
  assert.notEqual(started.cookies[0]?.value, NONCE);
  assert.equal(started.cookies[0]?.options?.httpOnly, true);
  assert.equal(started.cookies[0]?.options?.secure, true);
  assert.equal(started.cookies[0]?.options?.sameSite, "none");
  assert.equal(started.cookies[0]?.options?.path, "/");
  assert.equal(started.cookies[0]?.options?.maxAge, 120);
  assert.equal(started.cookies[0]?.options?.domain, undefined);
  assert.equal(started.headers["Cache-Control"], "no-store");
  assert.equal(started.headers["Referrer-Policy"], "no-referrer");
  assert.equal(started.headers["X-Robots-Tag"], "noindex");
});

test("arrive accepts one Ask handoff and refuses the same assertion on replay", async () => {
  const keys = pair();
  const env = enabled(keys.publicSpki);
  const minted = continueAssertion(keys.privatePkcs8, NONCE);
  const consume = ports();
  const first = await arriveSpecialistHandoff({
    request: arriveRequest({
      assertion: minted.assertion,
      signature: minted.signature,
      nonce: NONCE,
      cookie: handoffNonceHash(NONCE),
      wrapped: true,
    }),
    env,
    consumePorts: consume,
    sessionPorts: sessionPorts(),
    nowMs: NOW,
  });
  assert.equal(first.reason, null);
  assert.equal(new URL(first.location).pathname, "/my-insurance");
  assert.equal(sessionCookie(first.cookies)?.name, AUTH_COOKIE);
  assert.equal(first.cookies.find((cookie) => cookie.name === HANDOFF_NONCE_COOKIE)?.options?.maxAge, 0);
  assert.equal(first.headers["Referrer-Policy"], "no-referrer");

  const second = await arriveSpecialistHandoff({
    request: arriveRequest({
      assertion: minted.assertion,
      signature: minted.signature,
      nonce: NONCE,
      cookie: handoffNonceHash(NONCE),
      wrapped: true,
    }),
    env,
    consumePorts: consume,
    sessionPorts: sessionPorts(),
    nowMs: NOW,
  });
  assert.equal(second.reason, "replayed");
  assert.match(second.location, /reason=replayed/);
  assert.equal(sessionCookie(second.cookies), undefined);
  assert.equal(second.cookies.find((cookie) => cookie.name === HANDOFF_NONCE_COOKIE)?.options?.maxAge, 0);
});

test("arrive refuses a missing, forged, or foreign origin and sets no session cookie", async () => {
  const keys = pair();
  const env = enabled(keys.publicSpki);
  const minted = continueAssertion(keys.privatePkcs8, NONCE);
  const origins: Array<string | null> = [
    null,
    "null",
    "http://www.asktrusthub.com",
    "https://asktrusthub.com",
    "https://www.asktrusthub.com/",
    "https://www.asktrusthub.com.evil.example",
    "https://evil.example",
    "https://www.contractortrusthub.com",
    "https://www.movetrusthub.com",
    "https://www.lendertrusthub.com",
  ];
  for (const origin of origins) {
    const refused = await arriveSpecialistHandoff({
      request: arriveRequest({
        assertion: minted.assertion,
        signature: minted.signature,
        nonce: NONCE,
        cookie: handoffNonceHash(NONCE),
        origin,
      }),
      env,
      consumePorts: ports(),
      sessionPorts: sessionPorts(),
      nowMs: NOW,
    });
    assert.equal(refused.reason, "origin_rejected", String(origin));
    assert.equal(sessionCookie(refused.cookies), undefined, String(origin));
    assert.equal(refused.cookies.find((cookie) => cookie.name === HANDOFF_NONCE_COOKIE)?.options?.maxAge, 0);
  }

  const preview = "https://preview.example";
  const allowed = await arriveSpecialistHandoff({
    request: arriveRequest({
      assertion: minted.assertion,
      signature: minted.signature,
      nonce: NONCE,
      cookie: handoffNonceHash(NONCE),
      origin: preview,
    }),
    env: enabled(keys.publicSpki, { INSURANCE_ASK_ONE_CLICK_TEST_ORIGIN: preview }),
    consumePorts: ports(),
    sessionPorts: sessionPorts(),
    nowMs: NOW,
  });
  assert.equal(allowed.reason, null);

  for (const extra of [{ NODE_ENV: "production" }, { VERCEL_ENV: "production" }] as const) {
    const blocked = await arriveSpecialistHandoff({
      request: arriveRequest({
        assertion: minted.assertion,
        signature: minted.signature,
        nonce: NONCE,
        cookie: handoffNonceHash(NONCE),
        origin: preview,
      }),
      env: enabled(keys.publicSpki, {
        ...extra,
        INSURANCE_ASK_ONE_CLICK_TEST_ORIGIN: preview,
      }),
      consumePorts: ports(),
      sessionPorts: sessionPorts(),
      nowMs: NOW,
    });
    assert.equal(blocked.reason, "origin_rejected", JSON.stringify(extra));
    assert.equal(sessionCookie(blocked.cookies), undefined);
  }
});

test("arrive fails closed when the one-click flag or verify key is not exact", async () => {
  const keys = pair();
  const minted = continueAssertion(keys.privatePkcs8, NONCE);
  for (const flag of [undefined, "TRUE", "1", "false"] as const) {
    const env = enabled(keys.publicSpki);
    if (flag === undefined) delete env.INSURANCE_ASK_ONE_CLICK_ENABLED;
    else env.INSURANCE_ASK_ONE_CLICK_ENABLED = flag;
    const refused = await arriveSpecialistHandoff({
      request: arriveRequest({
        assertion: minted.assertion,
        signature: minted.signature,
        nonce: NONCE,
        cookie: handoffNonceHash(NONCE),
      }),
      env,
      consumePorts: ports(),
      sessionPorts: sessionPorts(),
      nowMs: NOW,
    });
    assert.equal(refused.reason, "linking_disabled", String(flag));
    assert.match(refused.location, /reason=linking_disabled/);
    assert.equal(sessionCookie(refused.cookies), undefined);
    assert.equal(refused.cookies.some((cookie) => cookie.name === HANDOFF_NONCE_COOKIE && cookie.value.length > 0), false);
  }

  const missingKey = enabled(keys.publicSpki);
  delete missingKey.MTH_SPECIALIST_IDENTITY_VERIFY_KEY;
  const invalidKey = enabled("not-a-key");
  for (const env of [missingKey, invalidKey]) {
    const refused = await arriveSpecialistHandoff({
      request: arriveRequest({
        assertion: minted.assertion,
        signature: minted.signature,
        nonce: NONCE,
        cookie: handoffNonceHash(NONCE),
      }),
      env,
      consumePorts: ports(),
      sessionPorts: sessionPorts(),
      nowMs: NOW,
    });
    assert.equal(refused.reason, "linking_unconfigured");
    assert.equal(sessionCookie(refused.cookies), undefined);
  }
});

test("arrive refuses a move or contractor assertion", async () => {
  const keys = pair();
  const env = enabled(keys.publicSpki);
  const hubs = [
    { purpose: "move.workspace:continue", aud: "https://www.movetrusthub.com", jti: "jti-move" },
    { purpose: "contractor.workspace:continue", aud: "https://www.contractortrusthub.com", jti: "jti-contractor" },
  ];
  for (const hub of hubs) {
    const foreign = continueAssertion(keys.privatePkcs8, NONCE, hub);
    const refused = await arriveSpecialistHandoff({
      request: arriveRequest({
        assertion: foreign.assertion,
        signature: foreign.signature,
        nonce: NONCE,
        cookie: handoffNonceHash(NONCE),
        wrapped: true,
      }),
      env,
      consumePorts: ports(),
      sessionPorts: sessionPorts(),
      nowMs: NOW,
    });
    assert.equal(refused.reason, "claims_rejected", hub.purpose);
    assert.equal(sessionCookie(refused.cookies), undefined);
  }
});

test("insurance revoke still accepts insurance.session:revoke without iss and refuses a replayed jti", async () => {
  const keys = pair();
  const nonce = "revoke-browser-nonce";
  const claims = {
    aud: "https://www.insurancetrusthub.com",
    centralExp: NOW + 60_000,
    contract: "mth-specialist-identity/1",
    email: "person@example.com",
    emailVerified: true,
    exp: NOW + 60_000,
    iat: NOW,
    jti: "revoke-jti-one-click",
    keyId: "mth-specialist-identity/1",
    nonceHash: createHash("sha256").update(nonce).digest("hex"),
    purpose: "insurance.session:revoke",
    sub: "ask-subject",
    unlink: false,
  };
  assert.deepEqual(Object.keys(claims), [
    "aud",
    "centralExp",
    "contract",
    "email",
    "emailVerified",
    "exp",
    "iat",
    "jti",
    "keyId",
    "nonceHash",
    "purpose",
    "sub",
    "unlink",
  ]);
  assert.equal(Object.prototype.hasOwnProperty.call(claims, "iss"), false);
  const assertion = JSON.stringify(claims);
  const signature = signBody(keys.privatePkcs8, assertion);
  const verifier = productionRevokeVerifier({ MTH_SPECIALIST_IDENTITY_VERIFY_KEY: keys.publicSpki }, NOW);
  assert.ok(verifier);
  const seen = new Set<string>();
  const revokePorts: RevocationPorts = {
    async consumeAssertion(input) {
      if (seen.has(input.jti)) return "replay";
      seen.add(input.jti);
      return "new";
    },
    async readLink() {
      return {
        askSub: "ask-subject",
        insuranceUserId: INSURANCE_USER,
        method: "new_specialist_account",
        sessionGeneration: 1,
        revokedAt: null,
        appMetadata: { session_generation: 1, mth_federated: true },
      };
    },
    async writeLink() {},
    async writeMetadata() {},
    async globalSignOut() {},
    async invalidateHandoffs() {
      return 0;
    },
  };
  const body = { assertion, signature, nonceCookie: nonce };
  const first = await executeSpecialistRevocationFromRequest({ body, verifier, ports: revokePorts });
  assert.equal(first.status, 200);
  assert.equal(first.body.reason, "revoked");
  const second = await executeSpecialistRevocationFromRequest({ body, verifier, ports: revokePorts });
  assert.equal(second.body.reason, "replayed");
  assert.notEqual(second.status, 200);
});

test("error copy ignores inherited property names and routes stay free of request logs", () => {
  const fallback = handoffErrorCopy(null);
  for (const reason of ["constructor", "toString", "__proto__", "valueOf"]) {
    const copy = handoffErrorCopy(reason);
    assert.equal(copy.title, fallback.title, reason);
    assert.equal(copy.body, fallback.body, reason);
    assert.match(copy.body, /Start again from Ask Trust Hub's My TrustHub menu/);
  }
  assert.equal(handoffErrorCopy("linking_disabled").title, HANDOFF_ERROR_COPY.linking_disabled.title);
  for (const copy of Object.values(HANDOFF_ERROR_COPY)) {
    assert.equal(/nonce|cookie|assertion|signature/i.test(`${copy.title} ${copy.body}`), false);
  }

  const files = [
    "lib/my-insurance/linking/specialist-identity-handoff.ts",
    "lib/my-insurance/linking/specialist-identity-complete.ts",
    "app/api/specialist-identity/begin/route.ts",
    "app/api/specialist-identity/arrive/route.ts",
    "app/my-insurance/handoff-error/page.tsx",
  ];
  for (const file of files) {
    const source = readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");
    assert.equal(source.includes("console."), false, file);
  }
  const page = readFileSync(new URL("../../../app/my-insurance/handoff-error/page.tsx", import.meta.url), "utf8");
  assert.match(page, /robots:\s*\{\s*index:\s*false/);
  assert.match(page, /href=\{ASK_MY_TRUSTHUB_URL\}/);
  assert.match(page, /href="\/my-insurance"/);
  assert.equal(
    readFileSync(new URL("./handoff-error-copy.ts", import.meta.url), "utf8").includes(
      'export const ASK_MY_TRUSTHUB_URL = "https://www.asktrusthub.com/my"',
    ),
    true,
  );
  const copySource = readFileSync(new URL("./handoff-error-copy.ts", import.meta.url), "utf8");
  assert.match(copySource, /Object\.hasOwn\(HANDOFF_ERROR_COPY, reason\)/);

  const middleware = readFileSync(new URL("../../../middleware.ts", import.meta.url), "utf8");
  const quotedStart = middleware.indexOf("'/((?!");
  const quotedEnd = middleware.indexOf("'", quotedStart + 1);
  const pattern = Function(`"use strict"; return ${middleware.slice(quotedStart, quotedEnd + 1)};`)() as string;
  const compiled = getMiddlewareMatchers([pattern], {})[0]?.regexp ?? "";
  const matcher = new RegExp(compiled);
  assert.match(pattern, /api\/specialist-identity\(\?:\/\|\$\)/);
  assert.equal(matcher.test("/api/specialist-identity/begin"), false);
  assert.equal(matcher.test("/api/specialist-identity/arrive"), false);
  assert.equal(matcher.test("/api/specialist-identity/consume"), false);
  assert.equal(matcher.test("/api/specialist-identity/revoke"), false);
  assert.equal(matcher.test("/api/account"), true);

  const health = readFileSync(new URL("../../../app/api/auth/network-handoff/health/route.ts", import.meta.url), "utf8");
  assert.match(health, /return NextResponse\.json\(\{\s*ok\s*\}\)/);
  assert.match(health, /isSupabaseConfigured\(\)/);
  assert.match(health, /isSupabaseAdminConfigured\(\)/);
  assert.match(health, /serviceRoleValid === true/);
  assert.match(health, /tableOk === true/);
  assert.match(health, /rpcOk === true/);
});
