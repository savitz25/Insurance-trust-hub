/**
 * Future promote/import must store every source token and must not invent
 * a generic Agency label. Claims follow the discovery policy.
 */
import type { LicenseEntry } from '@/types/supabase';
import { normalizeClassToken, splitClassTokens } from './discovery-policy';

export function sourceLicenseEntries(input: {
  state: string;
  licenseNumber: string;
  licenseTypes: Array<string | null | undefined>;
  /** Extra evidenced tokens, such as a Nevada qualification. Not a default class. */
  evidenceTypes?: Array<string | null | undefined>;
  verificationUrl: string;
  source: string;
  checkedAt: string;
  notes: string;
}): LicenseEntry[] {
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const raw of [...input.licenseTypes, ...(input.evidenceTypes ?? [])]) {
    for (const token of splitClassTokens(raw)) {
      const key = normalizeClassToken(token);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      tokens.push(token);
    }
  }
  const types = tokens.length > 0 ? tokens : [''];
  return types.map((type) => ({
    state: input.state,
    license_number: input.licenseNumber,
    type,
    verification_url: input.verificationUrl,
    source: input.source,
    checkedAt: input.checkedAt,
    method: 'automated',
    notes: input.notes,
    status: 'verified',
    identityMatchAccepted: true,
  }));
}
