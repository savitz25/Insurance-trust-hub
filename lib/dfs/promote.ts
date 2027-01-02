/**
 * Phase 4 — promote DFS producers → providers only when Phase 1 trust gates pass.
 */

import type { Provider } from '@/types/provider';
import type { LicenseInfo, ContactInfo } from '@/types/supabase';
import {
  canShowAsVerified,
  resolveProviderTrustState,
} from '@/lib/insurance/trust/provider-trust-state';
import { isSeedProviderId } from '@/lib/provenance/promotion';
import { rejectBailBondDirectoryPromotion } from '@/lib/directory/bail-bond-publication';
import {
  FL_DFS_LOOKUP_URL,
  FL_DFS_REGULATOR,
  FL_DFS_SOURCE_URL,
  matchLaunchCounty,
} from '@/lib/dfs/launch-counties';
import {
  capabilitiesToInsuranceTypes,
  capabilitiesToSpecialties,
  classifyLoas,
  type LoaCapability,
} from '@/lib/dfs/loa';
import { slugifyProducer, type NormalizedDfsProducer } from '@/lib/dfs/normalize';
import { mayPromoteToPublicProvider } from '@/lib/national/publication';
import {
  decideDiscovery,
  discoverySafeCategories,
  discoverySafeSpecialties,
} from '@/lib/national/classification/discovery-policy';
import { sourceLicenseEntries } from '@/lib/national/classification/promotion-guard';

export type DfsProducerRow = {
  id: string;
  entity_type: 'individual' | 'business';
  license_number: string;
  npn: string | null;
  legal_name: string;
  display_name: string;
  license_status: string;
  lines_of_authority: string[];
  city: string | null;
  county: string | null;
  county_normalized: string | null;
  state: string;
  zip: string | null;
  phone: string | null;
  email: string | null;
  resident_flag?: boolean | null;
  source_checked_at: string;
};

export type PromoteCandidateResult =
  | { ok: true; providerInsert: DbProviderInsert; trustState: 'verified' }
  | { ok: false; reason: string };

export type DbProviderInsert = {
  slug: string;
  name: string;
  provider_type: 'independent_agent' | 'brokerage' | 'specialist';
  categories: string[];
  states_licensed: string[];
  cities: string[];
  license_info: LicenseInfo;
  specialties: string[];
  rating: number;
  review_count: number;
  verified: boolean;
  description: string | null;
  short_description: string | null;
  contact: ContactInfo;
};

/** Build a Provider-shaped object for Phase 1 trust evaluation (pre-insert). */
export function candidateToTrustProbe(
  p: DfsProducerRow | NormalizedDfsProducer,
  opts: { checkedAt: string; identityMatchAccepted: boolean }
): Provider {
  const isNorm = 'licenseNumber' in p;
  const id = isNorm
    ? `dfs-probe-${(p as NormalizedDfsProducer).licenseNumber}`
    : (p as DfsProducerRow).id;
  const licenseNumber = isNorm
    ? (p as NormalizedDfsProducer).licenseNumber
    : (p as DfsProducerRow).license_number;
  const name = isNorm
    ? (p as NormalizedDfsProducer).displayName
    : (p as DfsProducerRow).display_name;
  const city = isNorm
    ? (p as NormalizedDfsProducer).city ?? ''
    : (p as DfsProducerRow).city ?? '';
  const phone = isNorm
    ? (p as NormalizedDfsProducer).phone
    : (p as DfsProducerRow).phone;

  return {
    id,
    slug: slugifyProducer(name, licenseNumber),
    name,
    city,
    state: 'FL',
    zip: isNorm ? (p as NormalizedDfsProducer).zip : (p as DfsProducerRow).zip,
    phone,
    insurance_types: ['health'],
    specialties: ['Independent Agency'],
    rating: 0,
    review_count: 0,
    is_verified: true,
    license_number: licenseNumber,
    license_state: 'FL',
    license_source: FL_DFS_REGULATOR,
    license_source_url: FL_DFS_LOOKUP_URL,
    license_checked_at: opts.checkedAt,
    license_method: 'automated',
    license_identity_match_accepted: opts.identityMatchAccepted,
    license_notes: isNorm
      ? undefined
      : (p as DfsProducerRow).lines_of_authority?.join('; ') || undefined,
  };
}

/**
 * Decide whether a DFS producer may be promoted to public verified inventory.
 */
export function evaluatePromotionEligibility(
  producer: DfsProducerRow,
  opts?: { identityMatchAccepted?: boolean; now?: Date }
): PromoteCandidateResult {
  if (isSeedProviderId(producer.id)) {
    return { ok: false, reason: 'seed_entity_id' };
  }
  const publication = mayPromoteToPublicProvider({
    entityType: producer.entity_type,
  });
  if (!publication.ok) {
    return { ok: false, reason: publication.reason };
  }
  if (!producer.license_number?.trim()) {
    return { ok: false, reason: 'missing_license_number' };
  }
  if (/inactive|expired|revoked|suspended/i.test(producer.license_status || '')) {
    return { ok: false, reason: 'inactive_status' };
  }
  if (!producer.display_name?.trim() && !producer.legal_name?.trim()) {
    return { ok: false, reason: 'missing_name' };
  }
  const bailBlock = rejectBailBondDirectoryPromotion({
    legalName: producer.legal_name,
    displayName: producer.display_name,
    licenseEvidence: producer.lines_of_authority,
  });
  if (bailBlock) return bailBlock;

  const checkedAt =
    producer.source_checked_at || (opts?.now ?? new Date()).toISOString();
  const identityMatchAccepted = opts?.identityMatchAccepted ?? true;

  const probe = candidateToTrustProbe(producer, {
    checkedAt,
    identityMatchAccepted,
  });
  const state = resolveProviderTrustState(probe);
  if (!canShowAsVerified(state)) {
    return {
      ok: false,
      reason: `trust_state_${state}`,
    };
  }

  const caps: LoaCapability[] = classifyLoas(producer.lines_of_authority ?? []);
  const entityType = producer.entity_type;
  const discovery = decideDiscovery({
    jurisdiction: 'FL',
    licenseTypes: producer.lines_of_authority,
  });
  const explicitLines = producer.lines_of_authority ?? [];
  const categories = discoverySafeCategories(
    discovery,
    capabilitiesToInsuranceTypes(caps),
    explicitLines
  );
  const specialties = discoverySafeSpecialties(
    discovery,
    capabilitiesToSpecialties(caps, entityType),
    explicitLines
  );
  const name = producer.display_name || producer.legal_name;
  const city = producer.city || '';
  const county = producer.county;
  const hqState = (producer.state || 'FL').toUpperCase().slice(0, 2) || 'FL';
  const flAddress = hqState === 'FL';
  const residency: 'resident' | 'non_resident' =
    producer.resident_flag === false || !flAddress ? 'non_resident' : 'resident';
  const homeState = !flAddress ? hqState : null;

  const short = [
    !discovery.generalAgencyDiscovery
      ? 'Florida license on record'
      : residency === 'non_resident'
        ? 'FL-licensed (non-resident)'
        : `Florida DFS-licensed ${entityType === 'business' ? 'agency' : 'producer'}`,
    city ? `office in ${city}` : null,
    homeState ? `(home office ${homeState})` : null,
    flAddress && county ? `(${county} County)` : null,
    '— verified Florida research listing. Re-check license status on official DFS tools.',
  ]
    .filter(Boolean)
    .join(' ');

  const description = [
    `${name} appears in Florida DFS valid license bulk data.`,
    producer.lines_of_authority?.length
      ? `Reported lines of authority: ${producer.lines_of_authority.join('; ')}.`
      : null,
    residency === 'non_resident'
      ? `FL-licensed non-resident firm. Home office state on file: ${homeState || hqState} (address metadata only — not a verified ${homeState || 'home-state'} license).`
      : null,
    'This listing is for independent research only. We do not sell insurance, take lead fees, or rank by payment.',
    'Medicare specialty claims are not inferred from DFS alone.',
    `Source: ${FL_DFS_REGULATOR}. Verify: ${FL_DFS_LOOKUP_URL}`,
  ]
    .filter(Boolean)
    .join(' ');

  const license_info: LicenseInfo = {
    licenses: sourceLicenseEntries({
      state: 'FL',
      licenseNumber: producer.license_number,
      licenseTypes: producer.lines_of_authority ?? [],
      verificationUrl: FL_DFS_LOOKUP_URL,
      source: FL_DFS_REGULATOR,
      checkedAt,
      notes: `Imported from ${FL_DFS_SOURCE_URL}; residency=${residency}; home_address_state=${homeState ?? 'n/a'}; identity match accepted for promotion. FL license only — home state is not a second verified jurisdiction.`,
    }),
    audit: [
      {
        at: checkedAt,
        method: 'automated',
        action: 'phase4_dfs_promote',
        notes: `county=${county ?? 'unknown'}`,
        license_number: producer.license_number,
      },
    ],
  };

  const launchCounty = flAddress ? matchLaunchCounty(county) : null;
  const contact: ContactInfo = {
    phone: producer.phone ?? undefined,
    email: producer.email ?? undefined,
    address: {
      street: '',
      city: city || (flAddress ? 'Florida' : city) || '',
      state: hqState,
      zip: producer.zip || '',
    },
    residency,
    home_address_state: homeState || undefined,
    ...(launchCounty
      ? {
          county: launchCounty.displayName,
          county_normalized: launchCounty.id.replace(/_/g, '-').toUpperCase(),
          launch_county_id: launchCounty.id,
        }
      : flAddress && county
        ? {
            county: county.trim(),
            county_normalized: county.trim().toUpperCase().replace(/\s+COUNTY$/i, '').trim(),
          }
        : {}),
  };

  const providerInsert: DbProviderInsert = {
    slug: slugifyProducer(name, producer.license_number),
    name,
    provider_type: entityType === 'business' ? 'brokerage' : 'independent_agent',
    categories,
    states_licensed: ['FL'],
    cities: city ? [city] : [],
    license_info,
    specialties,
    rating: 0,
    review_count: 0,
    verified: true,
    short_description: short,
    description,
    contact,
  };

  return { ok: true, providerInsert, trustState: 'verified' };
}

/** Guard: never promote seed-like ids into public inventory. */
export function assertNotSeedPromotion(entityId: string): void {
  if (isSeedProviderId(entityId) || entityId.startsWith('fallback-')) {
    throw new Error(`Refusing to promote seed entity: ${entityId}`);
  }
}
