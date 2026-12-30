/**
 * Saved-row keys for My Insurance.
 * Insurer saves use a namespaced slug so they never collide with agency slugs
 * and need zero migrations on public.saved_providers.
 */
export const INSURER_SAVE_PREFIX = 'insurer:' as const;

export function isInsurerSaveKey(slug: string | null | undefined): boolean {
  return String(slug || '').startsWith(INSURER_SAVE_PREFIX);
}

export function insurerSaveKey(slug: string): string {
  const raw = String(slug || '').trim();
  if (!raw) return raw;
  if (raw.startsWith(INSURER_SAVE_PREFIX)) return raw;
  return `${INSURER_SAVE_PREFIX}${raw}`;
}

export function savedEntitySlug(key: string): string {
  const raw = String(key || '').trim();
  if (raw.startsWith(INSURER_SAVE_PREFIX)) return raw.slice(INSURER_SAVE_PREFIX.length);
  return raw;
}

/** Resolve a saved key to its public research profile path. */
export function savedProfilePath(key: string): string {
  const raw = String(key || '').trim();
  if (raw.startsWith(INSURER_SAVE_PREFIX)) {
    return `/insurers/${raw.slice(INSURER_SAVE_PREFIX.length)}`;
  }
  return `/providers/${raw}`;
}

export function savedProfileOriginPath(origin: string, key: string): string {
  return `${origin.replace(/\/$/, '')}${savedProfilePath(key)}`;
}
