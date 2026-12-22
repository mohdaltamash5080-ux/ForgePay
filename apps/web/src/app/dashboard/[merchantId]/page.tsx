'use client';

import type { Overview, Page, TransactionRow } from '@forgepay/contracts';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { RangeFilter } from '@/components/range-filter';
import {
  Button,
  cn,
  EmptyState,
  ErrorState,
  FilterSelect,
  LoadingRows,
  PageHeader,
  Skeleton,
} from '@/components/ui';
import { browserTimeZone, lastDays } from '@/lib/date-range';
import { formatMoney, formatPercent, METHOD_NAMES } from '@/lib/format';
import { useMerchant, useMerchantData } from '@/lib/session';
import { toQuery, useFilters } from '@/lib/use-filters';
import { NewTestPayment } from './new-test-payment';
import { TransactionTable } from './transaction-table';
import { VolumeChart } from './volume-chart';

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-xl font-semibold">{children}</dd>
    </div>
  );
}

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
  const { get, setFilters } = useFilters();
  const [creating, setCreating] = useState(false);
  const range = get('from') && get('to') ? { from: get('from'), to: get('to') } : lastDays(30);
  const currency = get('currency');
  const query = toQuery({ ...range, currency, timeZone: browserTimeZone() });
  const overview = useMerchantData<Overview>(`/overview${query}`);
  const recent = useMerchantData<Page<TransactionRow>>('/payments?limit=6');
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

      <div className="flex flex-wrap items-center gap-2">
        <RangeFilter value={range} onChange={(value) => setFilters({ ...value })} />
        {data && data.currencies.length > 1 && (
          <FilterSelect
            label="Currency"
            value={data.currency}
            onChange={(event) => setFilters({ currency: event.target.value })}
          >
            {data.currencies.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </FilterSelect>
        )}
      </div>

      {overview.error && !data && (
        <ErrorState message={overview.error.message} onRetry={() => void overview.refetch()} />
      )}
      {overview.isPending && (
        <div role="status" aria-label="Loading your numbers">
          <Skeleton className="h-96" />
        </div>
      )}
      {data && (
        <section
          aria-label="Payments in this period"
          className={cn(
            'grid gap-6 rounded-lg border border-line bg-surface p-5 transition-opacity',
            overview.isPlaceholderData && 'opacity-60',
          )}
        >
          <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
            <div className="grid gap-1">
              <h2 className="text-sm text-muted">Payment volume</h2>
              <p className="text-4xl font-bold tracking-tight">
                {formatMoney(data.volume, data.currency)}
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
              <Stat label="Success rate">
                {data.successRate === null ? 'None yet' : formatPercent(data.successRate)}
              </Stat>
              <Stat label="Successful">{data.successful}</Stat>
              <Stat label="Failed or expired">{data.failed}</Stat>
              <Stat label="Pending">{data.pending}</Stat>
              <Stat label="Refunded">{formatMoney(data.refunded, data.currency)}</Stat>
            </dl>
          </div>
          <VolumeChart days={data.days} currency={data.currency} />
        </section>
      )}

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
