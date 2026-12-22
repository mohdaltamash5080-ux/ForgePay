import type { Overview } from '@forgepay/contracts';
import { RangeFilter } from './range-filter';
import type { ReactNode } from 'react';
import { browserTimeZone, lastDays } from '@/lib/date-range';
import { formatMoney, formatPercent } from '@/lib/format';
import { toQuery, useFilters } from '@/lib/use-filters';
import { cn, FilterSelect } from './ui';
import { VolumeChart } from './volume-chart';

export function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-xl font-semibold">{children}</dd>
    </div>
  );
}

/** The chosen days and currency, kept in the page address. */
export function usePeriod() {
  const { get, setFilters } = useFilters();
  const range = get('from') && get('to') ? { from: get('from'), to: get('to') } : lastDays(30);
  const query = toQuery({ ...range, currency: get('currency'), timeZone: browserTimeZone() });
  return { range, query, setFilters };
}

type FilterProps = Pick<ReturnType<typeof usePeriod>, 'range' | 'setFilters'> & {
  data: { currency: string; currencies: string[] } | undefined;
};

export function PeriodFilters({ range, setFilters, data }: FilterProps) {
  return (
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
  );
}

/** The large volume figure, its companions and the chart. */
export function VolumePanel({ data, stale }: { data: Overview; stale: boolean }) {
  return (
    <section
      aria-label="Payments in this period"
      className={cn(
        'grid gap-6 rounded-lg border border-line bg-surface p-5 transition-opacity',
        stale && 'opacity-60',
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
  );
}
