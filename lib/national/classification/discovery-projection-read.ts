/**
 * Read provider-jurisdiction membership for profile robots and the
 * directory switch. Called only when the projection flag is authorized.
 * A missing table, empty result, RLS denial, stale policy version,
 * partial jurisdiction set, or query error is not ready and must not
 * add noindex or hide a business.
 */

import { createPublicClient } from '@/lib/supabase/public';
import { DISCOVERY_POLICY_VERSION, type DiscoveryClass } from './discovery-policy';
import {
  type DiscoveryProjection,
  assessMembershipProjection,
  discoveryProjectionActive,
  projectionStatusAuthorizesActivation,
} from './discovery-projection-gate';
import {
  applyApprovedManualMemberships,
  isProviderGrainHold,
  type ManualDiscoveryMembership,
} from './manual-exceptions';

const MEMBERSHIP_CLASSES = new Set<DiscoveryClass>([
  'agency',
  'title',
  'excluded',
  'held',
  'unresolved',
  'producer',
]);

function isDiscoveryClass(value: string): value is DiscoveryClass {
  return MEMBERSHIP_CLASSES.has(value as DiscoveryClass);
}

let readinessCache: { at: number; value: boolean } | null = null;

/** Test and failure recovery. A denied or stale status read must not stay cached as ready. */
export function clearDiscoveryProjectionReadinessCache(): void {
  readinessCache = null;
}

/**
 * True only when the flag is authorized and backfill, count verification,
 * access, and refresh have all stamped this policy version. Backfill alone
 * stays false. Any error or missing stamp keeps the existing predicate.
 */
export async function discoveryMembershipDirectoryReady(): Promise<boolean> {
  if (!discoveryProjectionActive()) return false;
  const now = Date.now();
  if (readinessCache && now - readinessCache.at < 30_000) return readinessCache.value;
  let ready = false;
  try {
    const supabase = createPublicClient();
    if (supabase) {
      const { data, error } = await supabase
        .from('provider_discovery_projection_status')
        .select(
          'policy_version, backfill_completed_at, counts_verified_at, access_granted_at, refresh_installed_at, final_verified_at'
        )
        .eq('id', 1)
        .maybeSingle();
      ready = !error && projectionStatusAuthorizesActivation(data);
    }
  } catch {
    ready = false;
  }
  readinessCache = { at: now, value: ready };
  return ready;
}

export async function loadProfileDiscoveryProjection(
  providerId: string,
  expectedJurisdictions?: readonly string[] | null
): Promise<DiscoveryProjection | null> {
  if (!discoveryProjectionActive()) return null;
  if (!(await discoveryMembershipDirectoryReady())) {
    return { status: 'inactive', indexable: true };
  }
  try {
    const supabase = createPublicClient();
    if (!supabase) return { status: 'failed', indexable: true };
    const { data, error } = await supabase
      .from('provider_discovery_membership')
      .select(
        'jurisdiction, discovery_class, classification_evidence, source_table, policy_version'
      )
      .eq('provider_id', providerId);
    if (error || !data) return { status: 'failed', indexable: true };
    const memberships: Array<ManualDiscoveryMembership & { policyVersion: string }> = [];
    for (const row of data) {
      if (!isDiscoveryClass(row.discovery_class)) {
        return { status: 'failed', indexable: true };
      }
      const evidence = row.classification_evidence;
      memberships.push({
        jurisdiction: row.jurisdiction,
        discoveryClass: row.discovery_class,
        classificationEvidence:
          evidence === 'loa_only' || evidence === 'absent' || evidence === 'class' ? evidence : 'class',
        sourceTable: row.source_table,
        sourceRecordId: providerId,
        policyVersion: row.policy_version,
      });
    }
    const applied = applyApprovedManualMemberships(providerId, memberships);
    if (isProviderGrainHold(providerId) && applied.length === 0) {
      return { status: 'ready', indexable: false };
    }
    const stamped = applied.map((row) => {
      const stored = memberships.find((item) => item.jurisdiction === row.jurisdiction);
      return {
        discoveryClass: row.discoveryClass,
        jurisdiction: row.jurisdiction,
        policyVersion:
          row.sourceTable === 'manual_exception'
            ? DISCOVERY_POLICY_VERSION
            : stored?.policyVersion ?? null,
      };
    });
    return assessMembershipProjection({
      memberships: stamped,
      expectedJurisdictions,
    });
  } catch {
    return { status: 'failed', indexable: true };
  }
}
