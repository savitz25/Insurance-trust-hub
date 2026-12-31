/**
 * Canonical Insurance Trust Hub Supabase project.
 * Production service-role clients must target gojyhmbojbwbpiamoktq.
 * A future Insurance QA project is admitted only outside production, and
 * only when an explicit server flag plus a 20-character project ref are set.
 */
export const CANONICAL_INSURANCE_SUPABASE_PROJECT_REF = 'gojyhmbojbwbpiamoktq';
export const CANONICAL_INSURANCE_SUPABASE_URL =
  `https://${CANONICAL_INSURANCE_SUPABASE_PROJECT_REF}.supabase.co`;

/** Server-only service-role admission for a future Insurance QA project. Never a NEXT_PUBLIC flag. */
export const INSURANCE_QA_SUPABASE_APPROVAL_ENV = 'INSURANCE_QA_SUPABASE_APPROVED';
export const INSURANCE_QA_SUPABASE_PROJECT_REF_ENV = 'INSURANCE_QA_SUPABASE_PROJECT_REF';

const PROJECT_REF = /^[a-z0-9]{20}$/;

export function extractSupabaseProjectRef(url: string | undefined | null): string | null {
  if (!url?.trim()) return null;
  try {
    const host = new URL(url.trim()).hostname;
    const m = host.match(/^([a-z0-9]+)\.supabase\.co$/i);
    return m?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

export function isCanonicalInsuranceSupabaseUrl(url: string | undefined | null): boolean {
  return extractSupabaseProjectRef(url) === CANONICAL_INSURANCE_SUPABASE_PROJECT_REF;
}

export function readInsuranceQaProjectRef(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const ref = env[INSURANCE_QA_SUPABASE_PROJECT_REF_ENV]?.trim().toLowerCase();
  if (!ref || !PROJECT_REF.test(ref)) return null;
  if (ref === CANONICAL_INSURANCE_SUPABASE_PROJECT_REF) return null;
  return ref;
}

export function insuranceQaSupabaseUrl(ref: string): string {
  return `https://${ref}.supabase.co`;
}
