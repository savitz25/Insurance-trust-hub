/**
 * Read provider-jurisdiction membership for profile robots.
 * Called only when the projection flag is authorized. A missing table,
 * empty result, RLS denial, or query error is an absent projection and
 * must not add noindex.
 */

import { createPublicClient } from '@/lib/supabase/public';
import type { DiscoveryClass } from './discovery-policy';
import {
  type DiscoveryProjection,
  discoveryProjectionActive,
  projectionFromMemberships,
} from './discovery-projection-gate';
import {
  applyApprovedManualMemberships,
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

export async function loadProfileDiscoveryProjection(
  providerId: string
): Promise<DiscoveryProjection | null> {
  if (!discoveryProjectionActive()) return null;
  try {
    const supabase = createPublicClient();
    if (!supabase) return { status: 'absent', indexable: true };
    const { data, error } = await supabase
      .from('provider_discovery_membership')
      .select('jurisdiction, discovery_class, classification_evidence, source_table, source_record_id')
      .eq('provider_id', providerId);
    if (error || !data) return { status: 'absent', indexable: true };
    const memberships: ManualDiscoveryMembership[] = [];
    for (const row of data) {
      if (!isDiscoveryClass(row.discovery_class)) continue;
      const evidence = row.classification_evidence;
      memberships.push({
        jurisdiction: row.jurisdiction,
        discoveryClass: row.discovery_class,
        classificationEvidence:
          evidence === 'loa_only' || evidence === 'absent' || evidence === 'class' ? evidence : 'class',
        sourceTable: row.source_table,
        sourceRecordId: row.source_record_id,
      });
    }
    return projectionFromMemberships(applyApprovedManualMemberships(providerId, memberships));
  } catch {
    return { status: 'absent', indexable: true };
  }
}
