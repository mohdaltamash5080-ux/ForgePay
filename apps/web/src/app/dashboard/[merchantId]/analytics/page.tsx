'use client';

import type { Analytics } from '@forgepay/contracts';
import { PeriodFilters, usePeriod } from '@/components/figures';
import { HoursChart } from './hours-chart';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { formatDay, formatMoney, formatPercent } from '@/lib/format';
import { useData } from '@/lib/session';

export default function AnalyticsPage() {
  const { range, query, setFilters } = usePeriod();
  const { data, error, refetch, isPending } = useData<Analytics>(`/analytics${query}`, 30_000);
  return (
    <>
      <PageHeader title="Analytics" />
      <PeriodFilters range={range} setFilters={setFilters} data={data} />
      {error && !data && <ErrorState message={error.message} onRetry={() => void refetch()} />}
      {isPending && (
        <div role="status" aria-label="Loading your analytics">
          <Skeleton className="h-96" />
        </div>
      )}
      {data && (
        <>
          <Comparison data={data} />
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <section className="min-w-0 rounded-lg border border-line bg-surface p-5">
              <h2 className="font-semibold">When customers pay</h2>
              <p className="mb-4 text-sm text-muted">
                Successful payments by hour of the day, in your time zone
              </p>
              <HoursChart hours={data.hours} />
            </section>
            <Failures data={data} />
          </div>
        </>
      )}
    </>
  );
}

function Comparison({ data }: { data: Analytics }) {
  const { current, previous, currency } = data;
  const money = (amount: number | null) =>
    amount === null ? 'None' : formatMoney(amount, currency);
  const percent = (ratio: number | null) => (ratio === null ? 'None' : formatPercent(ratio));
  const rows: [string, string, string, string | null][] = [
    [
      'Payment volume',
      money(current.volume),
      money(previous.volume),
      change(current.volume, previous.volume),
    ],
    [
      'Successful payments',
      String(current.successful),
      String(previous.successful),
      change(current.successful, previous.successful),
    ],
    [
      'Average payment',
      money(current.average),
      money(previous.average),
      change(current.average, previous.average),
    ],
    [
      'Paying customers',
      String(current.customers),
      String(previous.customers),
      change(current.customers, previous.customers),
    ],
    [
      'Success rate',
      percent(current.successRate),
      percent(previous.successRate),
      points(current.successRate, previous.successRate),
    ],
    [
      'Failed or expired',
      String(current.failed),
      String(previous.failed),
      change(current.failed, previous.failed),
    ],
    [
      'Refunded',
      money(current.refunded),
      money(previous.refunded),
      change(current.refunded, previous.refunded),
    ],
  ];
  return (
    <section
      aria-label="Compared with the period before"
      className="overflow-hidden rounded-lg border border-line bg-surface"
    >
      <table className="w-full text-sm">
        <thead className="border-b border-line text-left text-muted [&_th]:px-3 [&_th]:py-2.5 [&_th]:font-medium [&_th:first-child]:pl-5 [&_th:last-child]:pr-5">
          <tr>
            <th>Figure</th>
            <th className="text-right">This period</th>
            <th className="hidden text-right sm:table-cell">
              {formatDay(previous.from)} to {formatDay(previous.to)}
            </th>
            <th className="hidden text-right sm:table-cell">Change</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line tabular-nums [&_td]:px-3 [&_td]:py-3 [&_td:last-child]:pr-5 [&_th]:py-3 [&_th]:pr-3 [&_th]:pl-5">
          {rows.map(([label, now, before, difference]) => (
            <tr key={label}>
              <th scope="row" className="text-left font-normal">
                {label}
              </th>
              <td className="text-right">
                <span className="text-base font-semibold">{now}</span>
                <span className="block text-muted sm:hidden">{difference ?? NO_CHANGE}</span>
              </td>
              <td className="hidden text-right text-muted sm:table-cell">{before}</td>
              <td className="hidden text-right whitespace-nowrap sm:table-cell">
                {difference ?? NO_CHANGE}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const NO_CHANGE = 'Nothing to compare';
const signed = (text: string, value: number) => (value > 0 ? `+${text}` : text.replace('-', '−'));

function change(now: number | null, before: number | null): string | null {
  if (now === null || !before) return null;
  // Next to a very small number, percentages stop saying anything.
  if (now > before * 10) return 'More than 10 times as much';
  const ratio = now / before - 1;
  return signed(formatPercent(ratio), ratio);
}
/** A rate is compared in points: from 80% to 90% is 10 points more, not 12.5%. */
function points(now: number | null, before: number | null): string | null {
  if (now === null || before === null) return null;
  const difference = Math.round((now - before) * 1000) / 10;
  return `${signed(String(difference), difference)} points`;
}

function Failures({ data }: { data: Analytics }) {
  const total = data.failures.reduce((sum, row) => sum + row.count, 0);
  return (
    <section className="min-w-0 rounded-lg border border-line bg-surface">
      <h2 className="px-5 pt-5 font-semibold">Why payments fail</h2>
      {total === 0 ? (
        <EmptyState title="Nothing failed">No payment failed or expired in this period.</EmptyState>
      ) : (
        <ul className="grid gap-5 p-5">
          {data.failures.map(({ code, message, count }) => (
            <li key={code} className="grid gap-1.5 text-sm">
              <div className="flex justify-between gap-4">
                <span className="font-medium">{message}</span>
                <span className="whitespace-nowrap tabular-nums">
                  {count} <span className="text-muted">({formatPercent(count / total)})</span>
                </span>
              </div>
              <div className="h-2 bg-line/60">
                <div className="h-full bg-accent" style={{ width: `${(count / total) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
