/**
 * Bound a PostgREST `count: 'planned'` estimate so directory pagination
 * never advertises an empty page-1, empty tail pages, or a cutoff while
 * the current page is full.
 *
 * Exact COUNT(*) is forbidden here (SQLSTATE 57014). Keep `count: 'planned'`.
 */
export function boundPlannedDirectoryTotal(input: {
  offset: number;
  limit: number;
  pageLength: number;
  plannedCount: number | null | undefined;
}): { total: number; approximate: boolean } {
  const offset = Math.max(0, input.offset);
  const limit = Math.max(1, input.limit);
  const pageLength = Math.max(0, input.pageLength);
  const plannedCount = input.plannedCount;

  if (pageLength === 0 && offset === 0) {
    return { total: 0, approximate: false };
  }

  if (pageLength < limit) {
    return { total: offset + pageLength, approximate: false };
  }

  const pageEnd = offset + pageLength;
  if (typeof plannedCount === 'number' && plannedCount <= pageEnd) {
    return { total: pageEnd + 1, approximate: true };
  }
  if (typeof plannedCount === 'number' && plannedCount > pageEnd) {
    return { total: plannedCount, approximate: true };
  }
  return { total: pageEnd + 1, approximate: true };
}
