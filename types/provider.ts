import type { InsuranceType, Specialty } from '@/lib/constants';
import type { ProviderEnrichment } from '@/lib/enrichment/types';

export interface Provider {
  id: string;
  slug: string;
  name: string;
  logo?: string | null;
  short_description?: string | null;
  description?: string | null;
  city: string;
  state: string;
  /** Structured launch county when present (DFS promote contact.county) */
  county?: string | null;
  county_normalized?: string | null;
  zip?: string | null;
  phone?: string | null;
  website?: string | null;
  insurance_types: InsuranceType[];
  specialties: Specialty[];
  rating: number;
  review_count: number;
  is_verified: boolean;
  /**
   * All license_info.licenses entries when mapped from DB.
   * Display fields below still use licenses[0] until INS-NAT-009.
   */
  licenses?: import('@/types/supabase').LicenseEntry[];
  /**
   * license_info.informational entries. Display-only plain text.
   * Not merged into `licenses` and not a trust-state input.
   */
  informational_licenses?: import('@/types/supabase').InformationalLicense[];
  /**
   * contact.business_supplied card. Labeled BUSINESS-SUPPLIED on the profile.
   * Not a regulator contact and not a JSON-LD credential.
   */
  business_supplied?: import('@/lib/providers/business-supplied').BusinessSuppliedView | null;
  /**
   * Published licensure states from providers.states_licensed.
   * A mailing address in another state is not an extra license.
   */
  states_licensed?: string[];
  /** Stored discovery class. undefined: not read. null: read, no row. */
  discovery_class?: import('@/lib/national/classification/discovery-policy').DiscoveryClass | null;
  license_number?: string | null;
  /** Phase 6B1 provenance — required with license for hard verified / indexable */
  license_state?: string | null;
  license_source?: string | null;
  license_source_url?: string | null;
  license_checked_at?: string | null;
  license_method?: 'manual' | 'automated' | 'operator_submitted' | 'seed' | null;
  license_notes?: string | null;
  /** Operator accepted name/identity match before attach */
  license_identity_match_accepted?: boolean | null;
  /** NV-1 — NV license residency. Home office state is not a second verified license. */
  residency?: 'resident' | 'non_resident' | null;
  home_address_state?: string | null;
  /** Medicare NPI when known from verified CMS data — never invent */
  npi?: string | null;
  years_in_business?: number | null;
  trust_score?: number;
  local_market_experience?: number;
  avg_response_hours?: number;
  bbb_rating?: string;
  carriers?: string[];
  /** Phase 6B2 secondary snapshots (Google/BBB) — never license authority */
  enrichment?: ProviderEnrichment | null;
  /**
   * Phase 6A — DFS appointment regulatory snapshot when attached.
   * Display only; never a quality rank or Medicare claim.
   */
  appointment_snapshot?: import('@/lib/dfs/appointments').ProviderAppointmentSnapshot | null;
  created_at?: string;
  updated_at?: string;
}

export interface ProviderFilters {
  state?: string;
  city?: string;
  insuranceType?: InsuranceType;
  specialty?: Specialty;
  verifiedOnly?: boolean;
  minRating?: number;
  query?: string;
  /** 5-digit ZIP — resolve to geo; never ILIKE against name */
  zip?: string;
  /** FL DFS launch county id (contact.launch_county_id) */
  launchCountyId?: string;
  limit?: number;
  offset?: number;
  /** Server sort for paginated directory. Default name — not a quality rank. */
  sort?: 'name' | 'rating' | 'reviews';
  /**
   * Research convenience only — agencies with a DFS appointment snapshot attached.
   * Does not imply quality, ranking, or paid placement.
   */
  hasAppointmentSnapshot?: boolean;
}