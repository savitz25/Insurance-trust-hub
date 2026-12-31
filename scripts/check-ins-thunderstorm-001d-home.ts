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
import { describeRecordDates } from "../components/home/insurance-home-intelligence";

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
ok(home.includes("describeRecordDates(") && home.includes("metrics.generatedAt") && home.includes("row.retrievedAt"), "headline dates come from stored values");

// R2: retrieval date and summary generation date are separate; >90 days is disclosed.
const generatedAt = (metricsJson as InsuranceNetworkMetricsV1).generatedAt;
const stored = keys.map((key) => inventory.find((r) => r.key === key)?.retrievedAt ?? null);
ok(stored.every((v) => typeof v === "string"), "every headline row has a stored retrieval date");
const fresh = describeRecordDates(stored, generatedAt, Date.parse("2026-10-01T00:00:00Z"));
ok(fresh.line === "Records retrieved Sep 13, 2026; summary generated Sep 29, 2026.", `stored-date wording: ${fresh.line}`);
ok(!fresh.stale && fresh.staleNotice === null, "18-day-old records are not flagged");
const edge = describeRecordDates(stored, generatedAt, Date.parse("2026-12-12T15:23:00.840Z"));
ok(edge.ageDays === 90 && !edge.stale, "exactly 90 days is not flagged");
const old = describeRecordDates(stored, generatedAt, Date.parse("2026-12-31T12:00:00Z"));
ok(old.stale && old.ageDays === 108, "records past 90 days are flagged");
ok(old.staleNotice === "These records are more than 90 days old (108 days since retrieval); current figures may differ.", `stale notice: ${old.staleNotice}`);
const mixed = describeRecordDates(["2026-09-20T00:00:00Z", "2026-09-13T15:23:00.840Z"], "2026-09-29T20:15:54.618Z", Date.parse("2026-10-01T00:00:00Z"));
ok(mixed.line.startsWith("Records retrieved Sep 13, 2026;"), "oldest retrieval date is shown");
const none = describeRecordDates([null], generatedAt, Date.now());
ok(none.line === "Summary generated Sep 29, 2026." && !none.stale, "no stored retrieval date: no retrieval claim");
ok(!/Sep 13|Sep 29|2026-09/.test(home), "no hardcoded dates in the homepage");
ok(home.includes("data-records-stale") && home.includes("{dates.staleNotice}"), "stale notice renders");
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

// Final R2 addendum: headline wording and the Research nav link.
const agencies = inventory.find((r) => r.key === "insurance_agencies");
ok(agencies?.value === 82071 && agencies.display === "82,071", "agency measure unchanged at 82,071");
ok(agencies?.label === "Insurance agencies", "inventory label unchanged on /research");
ok(home.includes('insurance_agencies: "Agency records in our research graph (before license-type filtering)"'), "homepage relabels the 82,071 headline");
ok(home.includes("{HEADLINE_LABELS[row.key] ?? row.label}"), "relabel applies to the headline only");
const design = src("lib/design/insurance-design-system.ts");
const navBlock = design.slice(design.indexOf("export const INSURANCE_HEADER_NAV"), design.indexOf("] as const;", design.indexOf("export const INSURANCE_HEADER_NAV")));
ok(navBlock.includes("{ href: '/research', label: 'Research' }"), "header Research links to /research");
ok(!navBlock.includes("{ href: '/tools', label: 'Research' }"), "header Research no longer links to /tools");
for (const [href, label] of [["/ask", "Ask"], ["/tools/marketplace-plan-research", "Marketplace"], ["/medicare", "Medicare"], ["/guides", "Guides"], ["/directory", "Directory"], ["/data/plan-complaint-index", "Data"], ["/methodology", "Methodology"]]) {
  ok(navBlock.includes(`{ href: '${href}', label: '${label}' }`), `nav keeps ${label}`);
}
const navbar = src("components/navbar.tsx");
ok(navbar.includes("{INSURANCE_HEADER_NAV.map((item) => (") && navbar.includes("const PRIMARY_NAV = INSURANCE_HEADER_NAV.filter"), "header and mobile menu both read INSURANCE_HEADER_NAV");

// C6 item 2: /research keeps the directory link the old homepage carried.
ok(
  research.includes('<Link href="/directory" data-intel-event="insurance_intel_research_agency"') &&
    research.includes("Search public directory listings →"),
  "/research links to /directory like the old homepage",
);
ok(research.includes('<a href="#states"'), "/research keeps the #states anchor link");

console.log(`INS-THUNDERSTORM-001D-HOME PASS ${n} checks`);
