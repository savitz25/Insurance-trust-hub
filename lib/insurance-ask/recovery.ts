import type { InsuranceResearchQuery, RecoveryAction } from "./contract";
import { resolveAllPlaceCodes } from "./us-cities";
export const OFFICIAL_RECOVERY = {
  FL: {
    agency: "Florida Department of Financial Services",
    jurisdiction: "FL",
    purpose: "Agency, producer, NPN, license and appointment search",
    url: "https://licenseesearch.fldfs.com/",
    checkedAt: "2026-09-12",
    liveCheck: "Search fields observed; no individual status determination.",
  },
  TX: {
    agency: "Texas Department of Insurance",
    jurisdiction: "TX",
    purpose: "Agent/agency licensing and official name/license research path",
    url: "https://www.tdi.texas.gov/agent/index.html",
    checkedAt: "2026-09-12",
    liveCheck: "Official licensing page and lookup link observed.",
  },
  IL: {
    agency: "Illinois Department of Insurance",
    jurisdiction: "IL",
    purpose: "Official agent/producer lookup guidance",
    url: "https://idoi.illinois.gov/companies/agent-lookup.html",
    checkedAt: "2026-09-12",
    liveCheck: "Official Agent Lookup page observed.",
  },
  US: {
    agency: "National Association of Insurance Commissioners",
    jurisdiction: "US",
    purpose:
      "Consumer insurance research and state insurance-department pathways",
    url: "https://content.naic.org/consumer",
    checkedAt: "2026-09-12",
    liveCheck:
      "Official consumer landing observed; no live identity verification.",
  },
} as const;
export const STATE_RESEARCH: Record<string, string> = {
  FL: "/florida",
  TX: "/texas",
  NJ: "/new-jersey",
  CA: "/california",
  WA: "/washington",
  CO: "/colorado",
  VA: "/virginia",
  NY: "/new-york",
  IL: "/illinois",
  LA: "/louisiana",
  AL: "/alabama",
  KY: "/kentucky",
  SC: "/south-carolina",
  MS: "/mississippi",
  AR: "/arkansas",
  OK: "/oklahoma",
  OR: "/oregon",
  PA: "/pennsylvania",
  NC: "/north-carolina",
  OH: "/ohio",
  GA: "/georgia",
  MA: "/massachusetts",
  TN: "/tennessee",
  MN: "/minnesota",
  MI: "/michigan",
  MD: "/maryland",
  NV: "/nevada",
  NE: "/nebraska",
  WI: "/wisconsin",
  NM: "/new-mexico",
  ID: "/idaho",
  WV: "/west-virginia",
};
function recoveryState(q: InsuranceResearchQuery): string | undefined {
  if (q.jurisdiction?.state) return q.jurisdiction.state;
  const fromCondition = q.conditions?.find((c) =>
    /jurisdiction|territory|geography|location/.test(c.meaning),
  )?.value;
  if (fromCondition && STATE_RESEARCH[fromCondition]) return fromCondition;
  const fromConditionCode = q.conditions?.map((c) => c.value).find((value) => STATE_RESEARCH[value]);
  if (fromConditionCode) return fromConditionCode;
  const fromName = resolveAllPlaceCodes(q.nameQuery ?? "")[0];
  if (fromName && STATE_RESEARCH[fromName]) return fromName;
  return undefined;
}

export function recoveryFor(q: InsuranceResearchQuery): RecoveryAction[] {
  const state = recoveryState(q);
  const out: RecoveryAction[] = [];
  if (q.conditions?.some((c) => /service territory/.test(c.meaning))) {
    if (
      state &&
      ["FL", "TX", "MA", "OH", "VT"].includes(state) &&
      q.entityClass === "agency"
    )
      out.push({
        type: "INTERNAL_RESEARCH",
        label: `Research agencies credentialed in ${state} instead`,
        destination:
          "/ask?" +
          new URLSearchParams({
            q: `insurance agencies credentialed in ${state}`,
          }),
        reason:
          "Explicit change from service territory to credential jurisdiction.",
        establishes: "Indexed state credential observations.",
        doesNotEstablish:
          "Service area, local office, appointment or availability.",
      });
    out.push({
      type: "INTERNAL_RESEARCH",
      label: "Browse public directory listings by ZIP instead",
      destination:
        "/ask?" + new URLSearchParams({ q: "insurance agency near me" }),
      reason: "Explicit directory research with a ZIP you enter.",
      establishes: "Public recorded-address listings.",
      doesNotEstablish: "Canonical identity, licensure or service territory.",
    });
  }

  if (q.conditions?.some((c) => c.meaning === "requested insurance product" && c.outcome === "UNSUPPORTED")) {
    const products = (
      q.requestedProduct ??
      q.conditions
        .filter((c) => c.meaning === "requested insurance product")
        .map((c) => c.value)
    ).join(", ");
    if (state && ["FL", "TX", "MA", "OH", "VT"].includes(state) && (q.entityClass === "agency" || !q.entityClass)) {
      out.push({
        type: "INTERNAL_RESEARCH",
        label: `Research agencies credentialed in ${state} without a product filter`,
        destination:
          "/ask?" +
          new URLSearchParams({
            q: `Show insurance agencies credentialed in ${state === "FL" ? "Florida" : state}.`,
          }),
        reason: `The statewide ${state} agency census is not a ${products || "product"}-qualified result. This alternative drops the requested product instead of pretending it was applied.`,
        establishes: "Indexed state credential observations for agencies.",
        doesNotEstablish: `${products || "Requested product"} authority, appointment, or service territory.`,
      });
    }
  }

  const pushInternal = (
    label: string,
    destination: string,
    reason: string,
    establishes: string,
    doesNotEstablish: string,
  ) => {
    if (out.some((action) => action.destination === destination)) return;
    out.push({
      type: "INTERNAL_RESEARCH",
      label,
      destination,
      reason,
      establishes,
      doesNotEstablish,
    });
  };

  if (state && STATE_RESEARCH[state])
    pushInternal(
      `Open ${state} ${q.entityClass ?? "insurance"} research`,
      STATE_RESEARCH[state]!,
      "Existing jurisdiction-specific research and source limitations.",
      "Only the published state evidence and class-specific capabilities described there.",
      "A complete roster, current authority, appointment or service territory.",
    );
  pushInternal(
    "Browse published insurers",
    "/insurers",
    "Published Wave-1 legal-insurer profiles are a bounded public cohort, not a complete national census.",
    "Access to published insurer research pages.",
    "A complete authorized-company roster, appointment, or product availability.",
  );
  pushInternal(
    "Browse the public directory",
    "/directory",
    "Verified public-directory listings are a separate grain from the regulatory identity graph.",
    "Access to published agency directory listings.",
    "Canonical identity, licensure, appointment, or service territory.",
  );
  if (state === 'MI') {
    const url = q.entityClass === 'agency'
      ? 'https://difs.state.mi.us/locators?searchtype=InsAgency'
      : q.entityClass === 'person'
        ? 'https://difs.state.mi.us/locators?searchtype=InsAgent'
        : q.entityClass === 'insurer'
          ? 'https://difs.state.mi.us/locators?searchtype=InsCompany'
          : 'https://www.michigan.gov/difs/industry/insurance/regulated-insurance-entities';
    out.push({
      type: 'OFFICIAL_SOURCE', label: 'Verify with Michigan DIFS', destination: url,
      reason: 'DIFS live license locator for the requested record class.',
      establishes: 'A live DIFS verification path.',
      doesNotEstablish: 'This Ask response did not perform a live license-status check.',
    });
  }
  const official =
    q.entityClass !== "insurer" && state && state in OFFICIAL_RECOVERY
      ? OFFICIAL_RECOVERY[state as keyof typeof OFFICIAL_RECOVERY]
      : OFFICIAL_RECOVERY.US;
  out.push({
    type: "OFFICIAL_SOURCE",
    label: `Official ${official.agency} research`,
    destination: official.url,
    reason: official.purpose,
    establishes:
      "Access to official research; enter the supplied identifier or name and inspect its class.",
    doesNotEstablish:
      "Providing this link is not a live status check or proof of authorization.",
  });
  if (official !== OFFICIAL_RECOVERY.US) {
    out.push({
      type: "OFFICIAL_SOURCE",
      label: `Official ${OFFICIAL_RECOVERY.US.agency} research`,
      destination: OFFICIAL_RECOVERY.US.url,
      reason: OFFICIAL_RECOVERY.US.purpose,
      establishes:
        "Access to official research; enter the supplied identifier or name and inspect its class.",
      doesNotEstablish:
        "Providing this link is not a live status check or proof of authorization.",
    });
  }
  return out;
}
