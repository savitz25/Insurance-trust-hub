/**
 * INS-THUNDERSTORM-001A: the one place the app reads public.provider_discovery_class.
 *
 * The table has one row per verified provider: provider_id, class, state.
 * 'class' mode is used only while that table answers with at least one row.
 * When it is absent (SQL not applied, or rolled back) every caller keeps the
 * predicate it used before the read model. There is no environment flag.
 */
import type { DiscoveryClass } from '@/lib/national/classification/discovery-policy';

export const DISCOVERY_CLASS_TABLE = 'provider_discovery_class';
export type DiscoverySourceMode = 'class' | 'legacy';

/** Shown on a list tied to a place. Neutral rows exist only in MS and VT. */
export const PLACE_LIST_CLASSES: readonly DiscoveryClass[] = ['agency', 'neutral'];
/** Shown when no place is given. */
export const NATIONAL_LIST_CLASSES: readonly DiscoveryClass[] = ['agency'];
/** A name search also finds published title agencies. */
export const NAME_SEARCH_CLASSES: readonly DiscoveryClass[] = ['agency', 'neutral', 'title'];

const MODE_TTL_MS = 60_000;
const MISSING = /\b(PGRST200|PGRST205|42P01)\b/;

/**
 * True only when PostgREST or Postgres says the relation does not exist.
 * HEAD responses have no body, so the Proxy-Status header is accepted too.
 */
export function isMissingDiscoveryClass(error: unknown, proxyStatus?: string | null): boolean {
  if (proxyStatus && MISSING.test(proxyStatus)) return true;
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && MISSING.test(code);
}

type ProbeResult = { data: unknown[] | null; error: unknown };
export type DiscoveryProbe = () => PromiseLike<ProbeResult>;

let remembered: { mode: DiscoverySourceMode; until: number } | null = null;
let pending: Promise<DiscoverySourceMode> | null = null;

/** Test-only. */
export function resetDiscoverySourceMode(): void {
  remembered = null;
  pending = null;
}

/** Called when a class read reports the relation missing, so the next read is legacy. */
export function noteDiscoveryClassMissing(): void {
  remembered = { mode: 'legacy', until: Date.now() + MODE_TTL_MS };
}

/** One small read per instance per minute, shared by concurrent callers. */
export function discoverySourceMode(probe: DiscoveryProbe): Promise<DiscoverySourceMode> {
  if (remembered && Date.now() < remembered.until) return Promise.resolve(remembered.mode);
  if (pending) return pending;
  const last = remembered?.mode ?? 'legacy';
  const task = (async (): Promise<DiscoverySourceMode> => {
    let mode: DiscoverySourceMode = last;
    try {
      const { data, error } = await probe();
      if (!error) mode = data && data.length > 0 ? 'class' : 'legacy';
      else if (isMissingDiscoveryClass(error)) mode = 'legacy';
      // Any other failure keeps the last known answer.
    } catch {
      mode = last;
    }
    remembered = { mode, until: Date.now() + MODE_TTL_MS };
    return mode;
  })();
  pending = task;
  void task.finally(() => {
    if (pending === task) pending = null;
  });
  return task;
}

interface ProbeClient {
  from(table: 'provider_discovery_class'): {
    select(columns: 'provider_id'): { limit(count: number): PromiseLike<ProbeResult> };
  };
}

export function discoverySourceModeFor(client: unknown): Promise<DiscoverySourceMode> {
  return discoverySourceMode(() =>
    (client as ProbeClient).from(DISCOVERY_CLASS_TABLE).select('provider_id').limit(1)
  );
}

/**
 * Run a read in the current mode. If the table disappeared after the mode was
 * remembered (a rollback), run the same read once more in legacy mode.
 */
export async function readWithDiscoverySource<R extends { error: unknown }>(
  client: unknown,
  run: (mode: DiscoverySourceMode) => PromiseLike<R>
): Promise<R> {
  const mode = await discoverySourceModeFor(client);
  const result = await run(mode);
  if (mode === 'class' && isMissingDiscoveryClass(result.error)) {
    noteDiscoveryClassMissing();
    return run('legacy');
  }
  return result;
}

/**
 * Select list with the class embedded. Inner keeps only matching providers and
 * applies before count and range. Typed as '*' because the row mapper reads the
 * embedded object itself.
 */
export function discoverySelect(columns: string, join: 'inner' | 'left'): '*' {
  const hint = join === 'inner' ? '!inner' : '';
  return `${columns}, ${DISCOVERY_CLASS_TABLE}${hint}(class, state)` as '*';
}

interface Filterable {
  eq(column: string, value: string): unknown;
  in(column: string, values: readonly string[]): unknown;
}

/** Class filter, plus the state that class was decided in. */
export function applyDiscoveryClass<T>(
  query: T,
  classes: readonly DiscoveryClass[],
  state?: string | null
): T {
  let next = (query as Filterable).in(`${DISCOVERY_CLASS_TABLE}.class`, [...classes]) as Filterable;
  if (state) next = next.eq(`${DISCOVERY_CLASS_TABLE}.state`, state) as Filterable;
  return next as T;
}

export interface DirectoryIntent {
  hasPlace: boolean;
  isNameSearch: boolean;
  isExactLicense: boolean;
  specialty?: string | null;
}

/**
 * Classes a directory read may return. null means no class filter:
 * an exact license number reaches every published row, held and excluded
 * included, and the Public Adjuster view keeps its own license predicate.
 */
export function directoryClasses(intent: DirectoryIntent): readonly DiscoveryClass[] | null {
  if (intent.isExactLicense) return null;
  if (intent.specialty === 'Public Adjuster') return null;
  if (intent.specialty === 'Title') return ['agency', 'title'];
  if (intent.isNameSearch) return NAME_SEARCH_CLASSES;
  return intent.hasPlace ? PLACE_LIST_CLASSES : NATIONAL_LIST_CLASSES;
}

const CLASSES: readonly string[] = ['agency', 'title', 'neutral', 'excluded', 'held'];

/**
 * Class from an embedded row. undefined: not read. null: read, no row.
 * An unexpected stored value is treated as held.
 */
export function embeddedDiscoveryClass(row: object): DiscoveryClass | null | undefined {
  if (!(DISCOVERY_CLASS_TABLE in row)) return undefined;
  const value = (row as Record<string, unknown>)[DISCOVERY_CLASS_TABLE];
  const first = (Array.isArray(value) ? value[0] : value) as { class?: unknown } | null | undefined;
  if (!first) return null;
  return CLASSES.includes(String(first.class)) ? (first.class as DiscoveryClass) : 'held';
}
