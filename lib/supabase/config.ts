/**
 * Shared Supabase environment configuration.
 * Never import service-role keys in client components.
 * Public URL/anon helpers stay as they were: they read the configured env.
 * Service-role targeting is a separate server-only guard.
 */
import {
  CANONICAL_INSURANCE_SUPABASE_PROJECT_REF,
  CANONICAL_INSURANCE_SUPABASE_URL,
  extractSupabaseProjectRef,
  INSURANCE_QA_SUPABASE_APPROVAL_ENV,
  insuranceQaSupabaseUrl,
  readInsuranceQaProjectRef,
} from './canonical-project';
import { readSupabaseKeyClaims } from './key-claims';

function readEnv(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** Vercel sets VERCEL_ENV on the server. */
export function deploymentEnv(): string | undefined {
  const value = process.env.VERCEL_ENV || process.env.NEXT_PUBLIC_VERCEL_ENV;
  return value && value.trim() ? value.trim() : undefined;
}

export function getSupabaseUrl(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    process.env.SUPABASE_URL?.trim()
  );
}

export function getSupabaseAnonKey(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
}

export function getSupabaseServiceRoleKey(): string | undefined {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
}

/**
 * Future Insurance QA project. False until a 20-character ref is set, the
 * server flag is 1, the URL matches that project, and the deployment is not
 * production. No QA project is assigned yet.
 */
export function isInsuranceQaSupabaseAdmitted(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const vercel = env.VERCEL_ENV || env.NEXT_PUBLIC_VERCEL_ENV;
  if (vercel?.trim() === 'production') return false;
  if (env[INSURANCE_QA_SUPABASE_APPROVAL_ENV] !== '1') return false;
  const ref = readInsuranceQaProjectRef(env);
  if (!ref) return false;
  const url = readEnv(env.NEXT_PUBLIC_SUPABASE_URL) || readEnv(env.SUPABASE_URL);
  return extractSupabaseProjectRef(url) === ref;
}

/**
 * Service-role clients never follow a mismatched project.
 * Production targets gojyhmbojbwbpiamoktq only.
 * Admitted Insurance QA (non-production only) may use that project's
 * service-role key against that URL. Cross-project keys stay refused.
 * Outside those gates, existing non-production URL+key targeting is unchanged.
 */
export function getServiceRoleSupabaseTarget(
  env: Record<string, string | undefined> = process.env,
): { url: string; key: string } | null {
  const key = readEnv(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!key) return null;
  const claims = readSupabaseKeyClaims(key);
  if (claims?.role && claims.role !== 'service_role') return null;

  const vercel = env.VERCEL_ENV || env.NEXT_PUBLIC_VERCEL_ENV;
  if (vercel?.trim() === 'production') {
    if (claims?.ref && claims.ref !== CANONICAL_INSURANCE_SUPABASE_PROJECT_REF) return null;
    if (claims?.ref === CANONICAL_INSURANCE_SUPABASE_PROJECT_REF) {
      return { url: CANONICAL_INSURANCE_SUPABASE_URL, key };
    }
    const publicUrl = readEnv(env.NEXT_PUBLIC_SUPABASE_URL) || readEnv(env.SUPABASE_URL);
    if (extractSupabaseProjectRef(publicUrl) !== CANONICAL_INSURANCE_SUPABASE_PROJECT_REF) {
      return null;
    }
    return publicUrl ? { url: publicUrl, key } : null;
  }

  if (isInsuranceQaSupabaseAdmitted(env)) {
    const qaRef = readInsuranceQaProjectRef(env);
    if (!qaRef) return null;
    const qaUrl = insuranceQaSupabaseUrl(qaRef);
    if (claims?.ref && claims.ref !== qaRef) return null;
    if (claims?.role === 'service_role' && claims.ref === qaRef) {
      return { url: qaUrl, key };
    }
    if (!claims?.ref) return { url: qaUrl, key };
    return null;
  }

  const url = readEnv(env.NEXT_PUBLIC_SUPABASE_URL) || readEnv(env.SUPABASE_URL);
  if (!url) return null;
  return { url, key };
}

/** True when public (anon) credentials are present — safe for browser + RSC reads. */
export function isSupabaseConfigured(): boolean {
  return Boolean(getSupabaseUrl() && getSupabaseAnonKey());
}

/** True when a service-role client can be built without crossing projects. */
export function isSupabaseAdminConfigured(): boolean {
  return getServiceRoleSupabaseTarget() !== null;
}

export function getAdminSecret(): string | undefined {
  return process.env.ADMIN_SECRET?.trim();
}
