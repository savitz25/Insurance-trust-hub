/**
 * Directory free-text → recognized US city (for `cities` text[] matching).
 * Exact-ZIP callers never go through this path. There is no `providers.city` column.
 */
import { matchKnownCity } from '@/lib/insurance-ask/us-cities';

/**
 * When the whole query is a recognized city name (optional trailing state),
 * return the canonical lowercase city key (e.g. "boca raton").
 */
export function recognizedDirectoryCityQuery(raw: string): string | null {
  const trimmed = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return null;
  const known = matchKnownCity(trimmed);
  if (!known) return null;
  const lower = trimmed.toLowerCase();
  if (lower === known) return known;
  if (!lower.startsWith(known)) return null;
  const rest = lower.slice(known.length).replace(/^[\s,]+/, '');
  if (!rest) return known;
  if (/^[a-z]{2}$/.test(rest)) return known;
  return null;
}

export function directoryCityColumnValue(cityKey: string): string {
  return cityKey.replace(/\s+/g, ' ').trim().toUpperCase();
}
