/**
 * INS-THUNDERSTORM-001C-R1 — bounded cache for anonymous state-directory
 * browsing. Not released and not wired into the directory page.
 *
 * Cacheable requests are an allow-listed state, page, sort, and specialty.
 * ZIP searches, free text, ratings, appointments, and request context are
 * not cached. The ZIP path stays on its existing indexed read.
 *
 * Failed loads are not stored. This module sets no response cache header
 * and does not share HTML through a CDN. Eligibility stays stamped with the classification registry
 * version and must be reconciled with B4 before STATE_DIRECTORY_CACHE_RELEASED
 * can change.
 */
import { discoveryPolicyCacheSegment } from '@/lib/national/classification/discovery-policy';
import { CLASSIFICATION_REGISTRY_VERSION } from '@/lib/national/classification/types';
import { DIRECTORY_PAGE_SIZE, DIRECTORY_SPECIALTIES } from '@/lib/directory/params';
import { LIVE_DIRECTORY_STATES } from '@/lib/research/empty-inventory';

export const STATE_DIRECTORY_CACHE_EPOCH = '001c-r1';
export const STATE_DIRECTORY_CACHE_TTL_MS = 60_000;
export const STATE_DIRECTORY_CACHE_MAX_PAGE = 20;
/** Integration gate. Stays false until B4 classification reconciliation. */
export const STATE_DIRECTORY_CACHE_RELEASED = false;

const SORTS = new Set(['name', 'rating', 'reviews']);
const SPECIALTIES = new Set<string>(DIRECTORY_SPECIALTIES);

export type StateBrowseCacheInput = {
  state?: string;
  page?: number;
  sort?: string;
  specialty?: string;
  q?: string;
  zip?: string;
  type?: string;
  minRating?: string;
  appointments?: string;
  insuranceContext?: string;
  requestedPlace?: string;
  verified?: string;
};

export type CachedStateDirectory<T> = {
  value: T;
  asOf: number;
  policy: string;
  cached: boolean;
};

type Entry<T> = { value: T; asOf: number };

const store = new Map<string, Entry<unknown>>();

export function stateDirectoryEligibilityPolicy(): string {
  return `${STATE_DIRECTORY_CACHE_EPOCH}:classification-registry:${CLASSIFICATION_REGISTRY_VERSION}:${discoveryPolicyCacheSegment()}:page-size:${DIRECTORY_PAGE_SIZE}`;
}

function blank(value: string | undefined): boolean {
  return !value || value.trim() === '';
}

/**
 * Null means "do not cache": call the live reader, including the ZIP path.
 */
export function stateDirectoryCacheKey(
  input: StateBrowseCacheInput,
  policy = stateDirectoryEligibilityPolicy()
): string | null {
  if (!blank(input.q) || !blank(input.zip) || !blank(input.type)) return null;
  if (!blank(input.minRating) || !blank(input.appointments)) return null;
  if (!blank(input.insuranceContext) || !blank(input.requestedPlace)) return null;
  if (input.verified === 'false') return null;

  const state = input.state?.trim().toUpperCase() ?? '';
  if (!LIVE_DIRECTORY_STATES.has(state)) return null;

  const page = input.page ?? 1;
  if (!Number.isInteger(page) || page < 1 || page > STATE_DIRECTORY_CACHE_MAX_PAGE) return null;

  const sort = blank(input.sort) ? 'name' : input.sort!.trim();
  if (!SORTS.has(sort)) return null;

  const specialty = blank(input.specialty) ? '' : input.specialty!.trim();
  if (specialty && !SPECIALTIES.has(specialty)) return null;

  return `state-directory:v1:${policy}:${state}:${page}:${sort}:${specialty}`;
}

export function clearStateDirectoryCache(): void {
  store.clear();
}

export function stateDirectoryCacheSize(): number {
  return store.size;
}

/**
 * When the cache is not released, this calls `load` and does not store the
 * result. Tests pass `allowUnreleased` to exercise the store. A thrown load
 * is never written, released or not.
 */
export async function readCachedStateDirectory<T>(
  key: string,
  load: () => Promise<T>,
  options?: { now?: number; allowUnreleased?: boolean }
): Promise<CachedStateDirectory<T>> {
  const now = options?.now ?? Date.now();
  const policy = stateDirectoryEligibilityPolicy();
  if (!STATE_DIRECTORY_CACHE_RELEASED && !options?.allowUnreleased) {
    const value = await load();
    return { value, asOf: now, policy, cached: false };
  }

  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && now - hit.asOf < STATE_DIRECTORY_CACHE_TTL_MS) {
    return { value: hit.value, asOf: hit.asOf, policy, cached: true };
  }

  try {
    const value = await load();
    store.set(key, { value, asOf: now });
    return { value, asOf: now, policy, cached: false };
  } catch (error) {
    if (hit) store.set(key, hit);
    throw error;
  }
}
