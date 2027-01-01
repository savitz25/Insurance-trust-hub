import { isReadyCount, type HeadCount } from '@/lib/dfs/provider-count';

/**
 * Directory chips and hub rows stay visible unless the count is ready and
 * exactly zero. An unavailable count is not treated as zero.
 */
export function shouldShowDirectoryCountEntry(count: HeadCount): boolean {
  return !isReadyCount(count) || count.value !== 0;
}

/**
 * Ready numeric value, or null when the count is unavailable.
 * Callers must not substitute 0 for a miss.
 */
export function readyDirectoryCountValue(count: HeadCount): number | null {
  return isReadyCount(count) ? count.value : null;
}
