import { InsuranceResearchInventory } from "@/components/research/insurance-research-inventory";
import { loadInsuranceNetworkMetrics } from "@/lib/metrics/load-network-metrics";
import { projectHomeIntelFromNetworkMetrics } from "@/lib/metrics/project-home-intel";
import { buildMetadata } from "@/lib/seo/metadata";

export const metadata = buildMetadata({
  title: "Insurance Research Inventory: Sources, Counts & Limits",
  description:
    "Every InsuranceTrustHub research measure with its definition, source, dates and limits: agencies, producers, legal insurers, licenses, appointments, complaints, examinations, rate filings and state coverage. No paid rankings or Trust Score.",
  path: "/research",
});

export default function ResearchInventoryPage() {
  const metrics = loadInsuranceNetworkMetrics();
  const intel = projectHomeIntelFromNetworkMetrics(metrics);
  return <InsuranceResearchInventory intel={intel} metrics={metrics} />;
}
