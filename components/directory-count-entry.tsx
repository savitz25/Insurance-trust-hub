import React from 'react';
import Link from 'next/link';
import { HeadCountValue } from '@/components/head-count-value';
import { shouldShowDirectoryCountEntry } from '@/lib/directory/count-visibility';
import type { HeadCount } from '@/lib/dfs/provider-count';

export function DirectoryStateCountChip({
  href,
  label,
  count,
  active,
  inactiveTone = 'trust',
}: {
  href: string;
  label: string;
  count: HeadCount;
  active: boolean;
  inactiveTone?: 'trust' | 'muted';
}) {
  if (!shouldShowDirectoryCountEntry(count)) return null;
  const className = active
    ? 'inline-flex rounded-full border border-primary bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground'
    : inactiveTone === 'muted'
      ? 'inline-flex rounded-full border px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:border-primary/40'
      : 'inline-flex rounded-full border border-trust/30 bg-trust/5 px-3 py-1.5 text-xs font-semibold text-trust hover:bg-trust/10';
  return (
    <Link href={href} className={className}>
      {label}
      <span className="ml-1.5 tabular-nums opacity-90">
        <HeadCountValue count={count} />
      </span>
    </Link>
  );
}

export function DirectoryHubCountRow({
  href,
  displayName,
  count,
  kind = 'county',
  appearance = 'trust-gap',
}: {
  href: string;
  displayName: string;
  count: HeadCount;
  kind?: 'county' | 'aggregate';
  appearance?: 'trust-gap' | 'trust' | 'aggregate-gap' | 'aggregate';
}) {
  if (!shouldShowDirectoryCountEntry(count)) return null;
  const className =
    kind === 'aggregate' && appearance === 'aggregate'
      ? 'inline-flex rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary'
      : kind === 'aggregate' && appearance === 'aggregate-gap'
        ? 'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary'
        : appearance === 'trust'
          ? 'inline-flex rounded-full border border-trust/30 bg-trust/5 px-3 py-1 text-xs font-semibold text-trust hover:bg-trust/10'
          : 'inline-flex items-center gap-1.5 rounded-full border border-trust/30 bg-trust/5 px-3 py-1 text-xs font-semibold text-trust hover:bg-trust/10';
  return (
    <Link href={href} className={className}>
      {displayName}
      <span className="tabular-nums opacity-80">
        <HeadCountValue count={count} />
      </span>
    </Link>
  );
}
