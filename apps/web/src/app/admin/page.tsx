'use client';

import type { AdminOverview } from '@forgepay/contracts';
import Link from 'next/link';
import { PeriodFilters, usePeriod, VolumePanel } from '@/components/figures';
import { cn, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import { useData } from '@/lib/session';

export default function PlatformPage() {
  const { range, query, setFilters } = usePeriod();
  const { data, error, refetch, isPending, isPlaceholderData } = useData<AdminOverview>(
    `/overview${query}`,
  );
  return (
    <>
      <PageHeader title="Platform" />
      {error && !data && <ErrorState message={error.message} onRetry={() => void refetch()} />}
      {isPending && (
        <div role="status" aria-label="Loading the platform figures">
          <Skeleton className="h-96" />
        </div>
      )}
      {data && (
        <>
          <NeedsAttention data={data} />
          <PeriodFilters range={range} setFilters={setFilters} data={data} />
          <VolumePanel data={data} stale={isPlaceholderData} />
          <section className="rounded-lg border border-line bg-surface">
            <h2 className="px-5 py-4 font-semibold">Busiest businesses</h2>
            {data.topMerchants.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-muted">No successful payments in this period.</p>
            ) : (
              <ol className="divide-y divide-line border-t border-line text-sm">
                {data.topMerchants.map(({ id, name, volume, payments }) => (
                  <li key={id} className="flex items-baseline justify-between gap-4 px-5 py-3">
                    <Link href={`/admin/merchants/${id}`} className="font-medium hover:underline">
                      {name}
                    </Link>
                    <span className="text-right tabular-nums">
                      <span className="font-medium">{formatMoney(volume, data.currency)}</span>{' '}
                      <span className="text-muted">
                        in {payments} {payments === 1 ? 'payment' : 'payments'}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </>
  );
}

const plural = (label: string, count: number) =>
  count === 1 ? label : label.endsWith('s') ? `${label}es` : `${label}s`;

function NeedsAttention({ data }: { data: AdminOverview }) {
  const { merchants, openDisputes, openRiskFlags } = data;
  const items = [
    { href: '/admin/disputes?status=OPEN', count: openDisputes, label: 'open dispute' },
    { href: '/admin/risk?status=OPEN', count: openRiskFlags, label: 'open risk flag' },
    {
      href: '/admin/merchants?status=SUSPENDED',
      count: merchants.suspended,
      label: 'suspended business',
    },
    { href: '/admin/merchants', count: merchants.active, label: 'active business' },
  ];
  return (
    <ul
      aria-label="Right now"
      className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 xl:grid-cols-4"
    >
      {items.map(({ href, count, label }) => (
        <li key={href} className="bg-surface">
          <Link href={href} className="flex items-baseline gap-2.5 px-5 py-4 hover:bg-line/30">
            <span className={cn('text-2xl font-bold tabular-nums', count === 0 && 'text-muted')}>
              {count}
            </span>
            <span className="text-sm">{plural(label, count)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
