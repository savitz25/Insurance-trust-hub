export type ActivityMetric =
  | { id: string; label: string; status: 'counted'; value: number }
  | { id: string; label: string; status: 'unavailable'; reason: string };

export type InsuranceAccountCounts = {
  providers: number | null;
  baskets: number | null;
  calculators: number | null;
  comparisons: number | null;
  sessions: number | null;
  wallets: number | null;
  reviews: number | null;
};

const UNAVAILABLE =
  'This count is hidden because the account read did not succeed. It is not zero.';

/**
 * Counts are separate labels. A failed read is unavailable, never 0.
 */
export function presentInsuranceAccountActivity(
  counts: InsuranceAccountCounts | null,
): ActivityMetric[] {
  const source = counts ?? {
    providers: null,
    baskets: null,
    calculators: null,
    comparisons: null,
    sessions: null,
    wallets: null,
    reviews: null,
  };
  return [
    metric('providers', 'Saved agencies in this Insurance account', source.providers),
    metric('baskets', 'Prescription lists in this Insurance account', source.baskets),
    metric('calculators', 'Saved calculator results in this Insurance account', source.calculators),
    metric('comparisons', 'Saved comparisons in this Insurance account', source.comparisons),
    metric('sessions', 'Research sessions in this Insurance account', source.sessions),
    metric('wallets', 'Research wallets in this Insurance account', source.wallets),
    metric('reviews', 'Reviews from this Insurance account', source.reviews),
    {
      id: 'device',
      label: 'Research stored on this device',
      status: 'unavailable',
      reason:
        'Device shortlists, wallets, and guest research stay on this device. They are not added to the account numbers.',
    },
  ];
}

function metric(id: string, label: string, value: number | null): ActivityMetric {
  if (value == null || !Number.isInteger(value) || value < 0) {
    return { id, label, status: 'unavailable', reason: UNAVAILABLE };
  }
  return { id, label, status: 'counted', value };
}

export function countFromResult(input: {
  error?: unknown;
  count?: number | null;
  data?: unknown[] | null;
}): number | null {
  if (input.error) return null;
  if (typeof input.count === 'number' && Number.isInteger(input.count) && input.count >= 0) {
    return input.count;
  }
  if (Array.isArray(input.data)) return input.data.length;
  return null;
}
