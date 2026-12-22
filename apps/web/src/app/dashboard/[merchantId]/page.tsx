'use client';

import type { Overview, Page, TransactionRow } from '@forgepay/contracts';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PeriodFilters, usePeriod, VolumePanel } from '@/components/figures';
import { Button, EmptyState, ErrorState, LoadingRows, PageHeader, Skeleton } from '@/components/ui';
import { formatMoney, formatPercent, METHOD_NAMES } from '@/lib/format';
import { useData, useMerchant } from '@/lib/session';
import { NewTestPayment } from './new-test-payment';
import { TransactionTable } from './transaction-table';

function Methods({ methods, currency }: Pick<Overview, 'methods' | 'currency'>) {
  const total = methods.reduce((sum, row) => sum + row.volume, 0);
  return (
    <ul className="grid gap-5 px-5 pb-5">
      {methods.map(({ method, volume, successful }) => (
        <li key={method} className="grid gap-1.5">
          <div className="flex justify-between gap-3 text-sm">
            <span className="font-medium">{METHOD_NAMES[method]}</span>
            <span className="tabular-nums">
              {formatMoney(volume, currency)}{' '}
              <span className="text-muted">({formatPercent(volume / total)})</span>
            </span>
          </div>
          <div className="h-2 bg-line/60">
            <div className="h-full bg-accent" style={{ width: `${(volume / total) * 100}%` }} />
          </div>
          <span className="text-sm text-muted">
            {successful} {successful === 1 ? 'payment' : 'payments'}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function OverviewPage() {
  const { home } = useMerchant();
  const [creating, setCreating] = useState(false);
  const { range, query, setFilters } = usePeriod();
  const overview = useData<Overview>(`/overview${query}`);
  const recent = useData<Page<TransactionRow>>('/payments?limit=6');
  const data = overview.data;

  return (
    <>
      <PageHeader title="Overview">
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden="true" className="size-4" />
          New test payment
        </Button>
      </PageHeader>
      <NewTestPayment open={creating} onOpenChange={setCreating} />

      <PeriodFilters range={range} setFilters={setFilters} data={data} />

      {overview.error && !data && (
        <ErrorState message={overview.error.message} onRetry={() => void overview.refetch()} />
      )}
      {overview.isPending && (
        <div role="status" aria-label="Loading your numbers">
          <Skeleton className="h-96" />
        </div>
      )}
      {data && <VolumePanel data={data} stale={overview.isPlaceholderData} />}

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_20rem]">
        <section className="min-w-0 rounded-lg border border-line bg-surface">
          <div className="flex items-center justify-between gap-3 px-5 py-4">
            <h2 className="font-semibold">Recent transactions</h2>
            <Link
              href={`${home}/payments`}
              className="text-sm font-medium text-accent hover:underline"
            >
              See all
            </Link>
          </div>
          {recent.isPending && <LoadingRows label="Loading transactions" />}
          {recent.error && !recent.data && (
            <ErrorState message={recent.error.message} onRetry={() => void recent.refetch()} />
          )}
          {recent.data?.items.length === 0 && (
            <EmptyState title="No payments yet">
              Use “New test payment” to open a checkout and pay with a pretend card.
            </EmptyState>
          )}
          {recent.data && recent.data.items.length > 0 && (
            <TransactionTable rows={recent.data.items} />
          )}
        </section>
        {data && (
          <section className="rounded-lg border border-line bg-surface">
            <h2 className="px-5 py-4 font-semibold">How customers paid</h2>
            {data.methods.length > 0 ? (
              <Methods methods={data.methods} currency={data.currency} />
            ) : (
              <p className="px-5 pb-5 text-sm text-muted">No successful payments in this period.</p>
            )}
          </section>
        )}
      </div>
    </>
  );
}
