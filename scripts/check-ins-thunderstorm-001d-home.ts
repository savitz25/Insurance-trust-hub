/**
 * INS-THUNDERSTORM-001D-HOME — consumer-first homepage acceptance.
 *   tsx scripts/check-ins-thunderstorm-001d-home.ts
 * Source-level checks: the homepage keeps search, the four journeys, a few
 * dated headline counts and state links; the full inventory lives on /research.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { buildInsuranceHomepageEvidenceInventory } from "../lib/metrics/insurance-home-evidence-inventory";
import metricsJson from "../data/home/insurance-network-metrics-v1.json";
import type { InsuranceNetworkMetricsV1 } from "../lib/metrics/insurance-network-metrics-v1";

const src = (p: string) => readFileSync(p, "utf8");
const page = src("app/page.tsx");
const home = src("components/home/insurance-home-intelligence.tsx");
const researchPage = src("app/research/page.tsx");
const research = src("components/research/insurance-research-inventory.tsx");
let n = 0;
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };

// Homepage: canonical root, indexable, independence claim, search preserved.
ok(/path:\s*["']\/["']/.test(page), "homepage canonical path /");
ok(!/noindex|robots:/i.test(page), "homepage sets no robots override");
ok(/no paid rankings/i.test(page), "homepage metadata keeps no-paid-rankings");
ok(home.includes("No paid ranking. No Trust Score."), "independence claim on homepage");
ok(home.includes("<InsuranceSpecialistSearchShell compact />"), "homepage mounts the Ask search");
ok(home.includes("<ZipSearch />"), "homepage keeps ZIP directory search");

// Four consumer journeys to existing routes.
for (const [label, href] of [
  ["Check an insurance license", "/tools/license-verification"],
  ["Find an insurance agency", "/directory"],
  ["Explore health insurance", "/marketplace"],
  ["Research Medicare", "/medicare"],
] as const) {
  ok(home.includes(label), `journey label: ${label}`);
  ok(home.includes(`href: "${href}"`), `journey href: ${href}`);
  const route = `app${href}/page.tsx`;
  ok(existsSync(route), `journey route exists: ${route}`);
}

// Inventory moved, not on the homepage.
ok(!home.includes("Trace this number"), "trace details are not on the homepage");
ok(!home.includes("INSURANCE_HOME_EVIDENCE_FAMILIES"), "full inventory families are not on the homepage");
ok(!home.includes("INSURANCE_HOMEPAGE_STATE_CARDS"), "detailed state cards are not on the homepage");
ok((home.match(/href="\/research"/g) ?? []).length >= 2, "homepage links to /research");
ok(home.includes('href="/states"'), "homepage links to /states");
ok(home.includes("PUBLISHED_STATES.map"), "homepage links every published state");

// Limited, dated headline metrics drawn from the accepted inventory.
const keys = [...home.matchAll(/^\s+"([a-z_]+)",$/gm)].map((m) => m[1]);
ok(keys.length === 3, "three inventory headline metrics plus the state count");
const inventory = buildInsuranceHomepageEvidenceInventory(metricsJson as InsuranceNetworkMetricsV1);
for (const key of keys) {
  const row = inventory.find((r) => r.key === key);
  ok(row && row.publicationStatus === "PUBLIC" && typeof row.value === "number", `headline ${key} is a public numeric measure`);
}
ok(home.includes("formatDate(metrics.generatedAt)") && home.includes("as of {countsAsOf}"), "headline counts are dated");
ok(!/verified agents|\d+\+\s|trusted by|best |top-rated/i.test(home), "no exaggerated trust claims on homepage");

// No unsupported specialty advertising on the homepage.
ok(!/\b(auto|home|life|renters|commercial|business|pet|umbrella|flood)\s+insurance\b/i.test(home.replace(/health insurance/gi, "")), "homepage does not advertise specialty lines");

// /research keeps the full inventory and is indexable.
ok(/path:\s*["']\/research["']/.test(researchPage), "/research canonical path");
ok(!/noindex|robots:/i.test(researchPage), "/research sets no robots override");
for (const needle of [
  "Trace this number",
  "INSURANCE_HOME_EVIDENCE_FAMILIES",
  "INSURANCE_HOMEPAGE_STATE_CARDS",
  "Featured published rosters",
  "There is no single “insurance company” identity",
  "Depth does not override publication safety",
  "Evidence supports research—not a verdict",
  "Inventory generated from {metrics.schemaVersion}",
  'id="inventory"',
  'id="states"',
  'href="/states"',
  'href="/ask"',
  'href="/methodology"',
  'href="/"',
]) ok(research.includes(needle), `/research keeps: ${needle}`);
ok((research.match(/<h1/g) ?? []).length === 1 && (home.match(/<h1/g) ?? []).length === 1, "one h1 per page");

console.log(`INS-THUNDERSTORM-001D-HOME PASS ${n} checks`);
