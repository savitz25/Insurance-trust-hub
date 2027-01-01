/**
 * ATH-METRICS-003B grain / staleness gates.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { publicationMetricInputs } from "./publication_metric_inputs.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");
const failures = [];
const assert = (c, m) => {
  if (!c) failures.push(m);
};

const v1 = JSON.parse(read("data/home/insurance-network-metrics-v1.json"));
const byKey = Object.fromEntries(v1.metrics.map((m) => [m.key, m]));
const pub = publicationMetricInputs();
// INS-THUNDERSTORM-001D-HOME: the inventory moved from the homepage to /research.
const hero = read("components/home/insurance-home-intelligence.tsx") + read("components/research/insurance-research-inventory.tsx");
const page = read("app/page.tsx");
const load = read("lib/national/load-home-intel.ts");

assert(v1.schemaVersion === "insurance-network-metrics-v1", "schema");
assert(typeof v1.sourceFingerprint === "string" && v1.sourceFingerprint.length === 64, "fingerprint");
assert(
  JSON.stringify(v1.publication.publishedStateIntelligencePaths) ===
    JSON.stringify(pub.publishedStateIntelligencePaths),
  "state intel paths match catalogs"
);
assert(v1.texas.snapshotFingerprint === pub.texasSnapshotFingerprint, "TX snapshot fingerprint");
assert(v1.florida.snapshotFingerprint === pub.floridaSnapshotFingerprint, "FL snapshot fingerprint");
assert(v1.newJersey.snapshotFingerprint === pub.newJerseySnapshotFingerprint, "NJ snapshot fingerprint");
assert(v1.california.snapshotFingerprint === pub.californiaSnapshotFingerprint, "CA snapshot fingerprint");
assert(v1.washington.snapshotFingerprint === pub.washingtonSnapshotFingerprint, "WA snapshot fingerprint");
assert(v1.washington.regulatedEntitiesAnnualReport === pub.washingtonRegulatedEntities, "WA annual-report entities");
assert(v1.washington.authorizedCompanies === null, "WA authorized companies not a number");
assert(v1.colorado.snapshotFingerprint === pub.coloradoSnapshotFingerprint, "CO snapshot fingerprint");
assert(v1.colorado.statisticalDirectoryRows === pub.coloradoStatisticalDirectoryRows, "CO statistical directory rows");
assert(v1.colorado.surplusLinesEligibleIdentities === pub.coloradoSurplusLinesEligibleIdentities, "CO surplus-lines identities");
assert(v1.colorado.authorizedCompanies === null, "CO authorized companies not a number");
assert(v1.virginia.snapshotFingerprint === pub.virginiaSnapshotFingerprint, "VA snapshot fingerprint");
assert(v1.virginia.statisticalDirectoryRows === pub.virginiaStatisticalDirectoryRows, "VA statistical directory rows");
assert(v1.virginia.authorizedCompanies === null, "VA authorized companies not a number");
assert(v1.newYork.snapshotFingerprint === pub.newYorkSnapshotFingerprint, "NY snapshot fingerprint");
assert(v1.newYork.directoryRows === pub.newYorkDirectoryRows, "NY directory rows");
assert(v1.newYork.authorizedCompanies === null, "NY authorized companies not a number");
assert(v1.illinois.snapshotFingerprint === pub.illinoisSnapshotFingerprint, "IL snapshot fingerprint");
assert(v1.illinois.directorsOrderObservations === pub.illinoisDirectorsOrderObservations, "IL Director's Orders observations");
assert(v1.illinois.directorsOrderObservations === 2896, "IL 2896 order observations");
assert(v1.illinois.authorizedCompanies === null, "IL authorized companies not a number");
assert(v1.oregon.snapshotFingerprint === pub.oregonSnapshotFingerprint, "OR snapshot fingerprint");
assert(v1.oregon.dfrInsuranceOrderDocuments === pub.oregonDfrInsuranceOrderDocuments, "OR DFR insurance order documents");
assert(v1.oregon.dfrInsuranceOrderDocuments === 738, "OR 738 order documents");
assert(v1.oregon.complaintTableRows === 1309, "OR 1309 complaint rows");
assert(v1.oregon.authorizedCompanies === null, "OR authorized companies not a number");
assert(v1.pennsylvania.snapshotFingerprint === pub.pennsylvaniaSnapshotFingerprint, "PA snapshot fingerprint");
assert(v1.pennsylvania.licensedCompaniesDistinctNaic === 1722, "PA 1722 licensed companies");
assert(v1.pennsylvania.enforcementActions === 3232, "PA 3232 enforcement actions");
assert(v1.pennsylvania.complaintTableRows === 595, "PA 595 complaint rows");
assert(v1.northCarolina.snapshotFingerprint === pub.northCarolinaSnapshotFingerprint, "NC snapshot fingerprint");
assert(v1.northCarolina.licensingActionRows === 2874, "NC 2874 licensing action rows");
assert(byKey.nc_licensing_action_rows.value === 2874, "NC licensing metric");
assert(byKey.nc_licensing_action_rows.value !== byKey.licensed_insurance_companies.value, "NC actions != national companies");
assert(byKey.pa_licensed_companies_distinct_naic.value === 1722, "PA licensed metric");
assert(byKey.pa_licensed_companies_distinct_naic.value !== byKey.licensed_insurance_companies.value, "PA companies != national companies");
assert(byKey.pa_enforcement_action_documents.value === 3232, "PA enforcement metric");
assert(byKey.pa_complaint_table_rows.value === 595, "PA complaint metric");
assert(v1.massachusetts.snapshotFingerprint === pub.massachusettsSnapshotFingerprint, "MA snapshot fingerprint");
assert(v1.massachusetts.licensedOrApprovedDistinctNaic === 1693, "MA 1693 licensed or approved companies");
assert(byKey.ma_licensed_or_approved_distinct_naic.value === 1693, "MA licensed or approved metric");
assert(byKey.ma_licensed_or_approved_distinct_naic.sourceAsOf === "2026-09-01", "MA company-list source clock");
assert(byKey.ma_licensed_or_approved_distinct_naic.value !== byKey.licensed_insurance_companies.value, "MA companies != national companies");
assert(byKey.ma_administrative_actions_observation_rows.value === 319, "MA 319 administrative-action rows");
assert(byKey.ma_agency_roster_count.value === null, "MA agency roster is not a number");
assert(byKey.ma_producer_roster_count.value === null, "MA producer roster is not a number");
assert(v1.tennessee.snapshotFingerprint === pub.tennesseeSnapshotFingerprint, "TN snapshot fingerprint");
assert(v1.tennessee.licensedCompaniesDistinctNaic === 2029, "TN 2029 licensed companies");
assert(byKey.tn_licensed_companies_distinct_naic.value === 2029, "TN licensed companies metric");
assert(byKey.tn_licensed_companies_distinct_naic.sourceAsOf === "2026-08-31", "TN company-list source clock");
assert(byKey.tn_licensed_companies_distinct_naic.value !== byKey.licensed_insurance_companies.value, "TN companies != national companies");
assert(byKey.tn_company_actions_index_lines.value === 234, "TN 234 company-action archive lines");
assert(byKey.tn_company_actions_index_lines.sourceAsOf === null, "TN actions archive prints no list date");
assert(byKey.tn_agency_roster_count.value === null, "TN agency roster is not a number");
assert(byKey.tn_producer_roster_count.value === null, "TN producer roster is not a number");
assert(byKey.tn_complaints_count.value === null, "TN complaint data is not a number");
assert(byKey.il_authorized_companies.value === null, "IL authorized metric not a number");
assert(byKey.il_authorized_companies.valueState === "UNKNOWN", "IL authorized not acquired");
assert(byKey.il_directors_order_observations.value === 2896, "IL 2896 order metric");
assert(byKey.il_directors_order_observations.value !== byKey.licensed_insurance_companies.value, "IL orders != national companies");
assert(byKey.wa_authorized_companies.value === null, "WA authorized metric not a number");
assert(byKey.wa_authorized_companies.valueState === "NOT_ACQUIRED", "WA authorized not acquired");
assert(byKey.wa_oic_regulated_entities_annual_report.value === 2924, "WA 2924 annual aggregate");
assert(byKey.wa_oic_regulated_entities_annual_report.value !== byKey.licensed_insurance_companies.value, "WA aggregate != national companies");
assert(byKey.co_authorized_companies.value === null, "CO authorized metric not a number");
assert(byKey.co_authorized_companies.valueState === "NOT_ACQUIRED", "CO authorized not acquired");
assert(byKey.co_statistical_report_naic_directory_rows.value === 1839, "CO 1839 directory rows");
assert(byKey.co_statistical_report_naic_directory_rows.value !== byKey.licensed_insurance_companies.value, "CO directory != national companies");
assert(byKey.co_surplus_lines_eligible_identities.value === 259, "CO 259 surplus identities");
assert(byKey.va_statistical_report_naic_directory_rows.value === 1546, "VA 1546 directory rows");
assert(byKey.va_statistical_report_naic_directory_rows.value !== byKey.licensed_insurance_companies.value, "VA directory != national companies");
assert(byKey.co_surplus_lines_eligible_identities.value !== byKey.co_statistical_report_naic_directory_rows.value, "CO surplus != directory");
assert(byKey.insurance_agencies.value === v1.nationalGraph.agencies, "agency metric matches graph");
assert(byKey.licensed_insurance_companies.value === v1.nationalGraph.legalInsurers, "legal insurer metric");
assert(byKey.insurance_producer_records.value === v1.nationalGraph.persons, "producer metric");
assert(byKey.appointments.value === pub.texasAgencyAppointments, "TX appointments");
assert(byKey.consumer_complaint_observations.value === pub.texasComplaintObservations, "TX complaints");
assert(byKey.market_conduct_examinations.value === pub.floridaMarketConductExamListings, "FL MC exams");
assert(byKey.rate_filing_observations.value === pub.texasRateFilings, "TX rate filings");
assert(byKey.cms_marketplace_evidence_observations.value === v1.nationalGraph.cmsMarketplaceObservations, "CMS");
assert(byKey.texas_authorized_companies.value === null, "TX authorized companies not a number");
assert(byKey.texas_authorized_companies.valueState === "NOT_ACQUIRED", "TX authorized not acquired");
assert(byKey.ca_admitted_insurer_universe.value === null, "CA admitted not a number");
assert(byKey.ca_admitted_insurer_universe.valueState === "NOT_ACQUIRED", "CA admitted not acquired");
assert(byKey.nj_surplus_lines_eligible_companies.value === null, "NJ surplus not a number");
assert(byKey.appointments.value !== byKey.insurance_agencies.value, "appointments != agencies");
assert(byKey.consumer_complaint_observations.value !== byKey.licensed_insurance_companies.value, "complaints != companies");
assert(byKey.market_conduct_examinations.value !== byKey.florida_financial_examinations.value, "MC != financial");
assert(byKey.cms_marketplace_evidence_observations.value !== byKey.insurance_agencies.value, "CMS != agencies");
assert(byKey.texas_tdi_agency_license_rows.value !== byKey.insurance_agencies.value, "TDI rows != graph agencies");
assert(v1.rejectedTotals.combinedInsuranceCompanies.status === "REJECTED", "combined companies rejected");
assert(v1.rejectedTotals.combinedInsuranceCompanies.publishAsHeadline === false, "no combined headline");
assert(byKey.appointments.sourceAsOf !== v1.generatedAt.slice(0, 10), "sourceAsOf != generatedAt");
assert(page.includes("loadInsuranceNetworkMetrics"), "homepage loads v1");
assert(page.includes("projectHomeIntelFromNetworkMetrics"), "homepage consumes v1");
assert(load.includes("projectHomeIntelFromNetworkMetrics") || page.includes("projectHomeIntelFromNetworkMetrics"), "loader/projector path");
assert(hero.includes("NetworkTrace") || hero.includes("Trace this number"), "trace this number");
assert(hero.includes("insurance_agencies"), "homepage uses agency metric key");
assert(hero.includes("licensed_insurance_companies"), "homepage uses licensed-company metric key");
assert(hero.includes("insurance_producer_records"), "homepage uses producer metric key");
assert(byKey.insurance_agencies.label === "Insurance agencies", "consumer agency label");
assert(byKey.licensed_insurance_companies.label === "Legal insurer identities", "consumer insurer label");
assert(byKey.insurance_producer_records.label === "Insurance producer records", "consumer producer label");
assert(!hero.includes("Agencies in the research graph"), "no internal agency title on homepage");
assert(!hero.includes("{item.grain}"), "grain is not a public card subtitle");
assert(!hero.includes("170,499"), "no hardcoded directory count");
assert(!hero.includes("13,547"), "no hardcoded carrier-kind count");
assert(!hero.includes("Florida is the only live state intelligence page"), "TX live copy");
assert(v1.publication.publicPeople === 0, "public people 0");
assert(v1.publication.publicGraphAgencies === 0, "public graph agencies 0");
assert(v1.publication.mayPublishPerson === false, "person profiles gated");

if (failures.length) {
  console.error("ATH-METRICS-003B FAIL");
  for (const f of failures) console.error(" -", f);
  process.exit(1);
}
console.log("ATH-METRICS-003B PASS network metric grain and staleness gates");
