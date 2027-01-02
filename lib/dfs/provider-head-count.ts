import 'server-only';

import { unstable_cache } from 'next/cache';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createPublicClient } from '@/lib/supabase/public';
import {
  COUNT_FRESH_MS,
  COUNT_MAX_AGE_MS,
  type HeadCount,
  unavailableCount,
} from './provider-count';
import { rememberCount } from './provider-count-flight';
import {
  structuredIdCountFilter,
  type ProviderCountField,
} from './provider-count-filter';
import {
  applyDiscoveryClass,
  DISCOVERY_CLASS_TABLE,
  discoverySelect,
  discoverySourceModeFor,
  isMissingDiscoveryClass,
  noteDiscoveryClassMissing,
  PLACE_LIST_CLASSES,
  type DiscoverySourceMode,
} from '@/lib/directory/discovery-class-source';
import { captureProviderStatementTimeout } from '@/lib/observability/sentry';
import { headCountTimeoutError, PROVIDERS_STATEMENT_ROUTE } from '@/lib/observability/sentry-policy';

const COUNT_TTL_MS = COUNT_FRESH_MS;

class DiscoveryClassMissingError extends Error {
  constructor() {
    super('provider discovery class unavailable');
  }
}

async function sourceMode(): Promise<DiscoverySourceMode> {
  const client = createPublicClient();
  return client ? discoverySourceModeFor(client) : 'legacy';
}

/** Count in the current mode. A table removed mid-flight is recounted in legacy mode. */
async function countInCurrentMode(
  count: (mode: DiscoverySourceMode) => Promise<HeadCount>
): Promise<HeadCount> {
  const mode = await sourceMode();
  try {
    return await count(mode);
  } catch (error) {
    if (mode !== 'class' || (await sourceMode()) === 'class') throw error;
    return count('legacy');
  }
}

function rejectProviderCount(
  error: unknown,
  count: number | null,
  proxyStatus: string | null
): asserts count is number {
  if (!error && count != null) return;
  if (isMissingDiscoveryClass(error, proxyStatus)) {
    noteDiscoveryClassMissing();
    throw new DiscoveryClassMissingError();
  }
  captureProviderStatementTimeout(headCountTimeoutError(error, proxyStatus), {
    route: PROVIDERS_STATEMENT_ROUTE,
    queryKind: 'count',
  });
  throw new Error('provider count unavailable');
}

function openCountClient(): { client: NonNullable<ReturnType<typeof createPublicClient>>; proxyStatus: () => string | null } | null {
  let proxyStatus: string | null = null;
  const client = createPublicClient((response) => {
    proxyStatus = response.headers.get('proxy-status');
  });
  if (!client) return null;
  return { client, proxyStatus: () => proxyStatus };
}

type CachedCount = { value: number; asOf: number };

async function queryStructuredCount(
  mode: DiscoverySourceMode,
  state: string,
  field: ProviderCountField,
  idsCsv: string
): Promise<CachedCount> {
  if (!isSupabaseConfigured()) throw new Error('provider count client unavailable');
  const opened = openCountClient();
  if (!opened) throw new Error('provider count client unavailable');
  const base = opened.client
    .from('providers')
    .select(mode === 'class' ? discoverySelect('id', 'inner') : 'id', { count: 'exact', head: true })
    .eq('verified', true);
  const scoped =
    mode === 'class'
      ? applyDiscoveryClass(base, PLACE_LIST_CLASSES, state)
      : base.contains('states_licensed', [state]);
  const { count, error } = await scoped.or(structuredIdCountFilter(idsCsv.split(','), field));
  rejectProviderCount(error, count, opened.proxyStatus());
  return { value: count, asOf: Date.now() };
}

async function queryStateCount(
  mode: DiscoverySourceMode,
  state: string,
  classesCsv: string
): Promise<CachedCount> {
  if (!isSupabaseConfigured()) throw new Error('provider count client unavailable');
  const opened = openCountClient();
  if (!opened) throw new Error('provider count client unavailable');
  // The class table holds verified providers only and its (state, class) index
  // answers this count without reading providers.
  const { count, error } = await (mode === 'class'
    ? opened.client
        .from(DISCOVERY_CLASS_TABLE)
        .select('provider_id', { count: 'exact', head: true })
        .eq('state', state)
        .in('class', classesCsv.split(','))
    : opened.client
        .from('providers')
        .select('id', { count: 'exact', head: true })
        .eq('verified', true)
        .contains('states_licensed', [state]));
  rejectProviderCount(error, count, opened.proxyStatus());
  return { value: count, asOf: Date.now() };
}

const cachedStructuredCount = unstable_cache(
  queryStructuredCount,
  ['provider-structured-head-count-v3'],
  { revalidate: 3600 }
);

const cachedStateCount = unstable_cache(
  queryStateCount,
  ['provider-state-head-count-v3'],
  { revalidate: 3600 }
);

async function loadCachedCount(cached: Promise<CachedCount>, live: () => Promise<CachedCount>) {
  const stored = await cached;
  if (Date.now() - stored.asOf < COUNT_MAX_AGE_MS) return stored;
  return live();
}

/** Exact verified count for one structured id key. Successes are reused for one hour. */
export function exactStructuredProviderCount(
  state: string,
  field: ProviderCountField,
  ids: readonly string[]
): Promise<HeadCount> {
  const idsCsv = [...new Set(ids.map((id) => id.trim()).filter(Boolean))].join(',');
  return countInCurrentMode((mode) =>
    rememberCount(`structured:${mode}:${state}:${field}:${idsCsv}`, COUNT_TTL_MS, () =>
      loadCachedCount(cachedStructuredCount(mode, state, field, idsCsv), () =>
        queryStructuredCount(mode, state, field, idsCsv)
      )
    )
  );
}

/** Exact verified count for one state license array. Successes are reused for one hour. */
export function exactVerifiedStateCount(state: string): Promise<HeadCount> {
  return countInCurrentMode((mode) => stateCount(mode, state, PLACE_LIST_CLASSES.join(',')));
}

function stateCount(mode: DiscoverySourceMode, state: string, classesCsv: string): Promise<HeadCount> {
  return rememberCount(`state:${mode}:${state}:${classesCsv}`, COUNT_TTL_MS, () =>
    loadCachedCount(cachedStateCount(mode, state, classesCsv), () =>
      queryStateCount(mode, state, classesCsv)
    )
  );
}

/**
 * Published insurance agencies in one state, from the class source only.
 * null when that source is not installed or has no agency class for the state.
 */
export async function countDiscoveryAgencies(state: string): Promise<number | null> {
  if (!isSupabaseConfigured() || (await sourceMode()) !== 'class') return null;
  try {
    const count = await stateCount('class', state, 'agency');
    return 'value' in count && count.value > 0 ? count.value : null;
  } catch {
    return null;
  }
}

/** A miss is unavailable. It is never stored or returned as zero. */
export async function countVerifiedProvidersInState(state: string): Promise<HeadCount> {
  if (!isSupabaseConfigured()) return unavailableCount();
  try {
    return await exactVerifiedStateCount(state);
  } catch {
    return unavailableCount();
  }
}
