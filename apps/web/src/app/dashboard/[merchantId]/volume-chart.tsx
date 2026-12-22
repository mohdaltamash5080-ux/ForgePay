'use client';

import type { Overview } from '@forgepay/contracts';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDay, formatMoney, formatMoneyShort } from '@/lib/format';

type Bucket = Overview['days'][number] & { until: string };

/** One bar per day, or per week when days would be too thin to see. */
function toBuckets(days: Overview['days']): Bucket[] {
  const size = days.length > 92 ? 7 : 1;
  const buckets: Bucket[] = [];
  days.forEach((day, index) => {
    const last = buckets.at(-1);
    if (last && index % size !== 0) {
      last.volume += day.volume;
      last.successful += day.successful;
      last.refunded += day.refunded;
      last.until = day.date;
    } else {
      buckets.push({ ...day, until: day.date });
    }
  });
  return buckets;
}

const bucketName = ({ date, until }: Bucket) =>
  date === until
    ? formatDay(date, { weekday: 'short' })
    : `${formatDay(date)} to ${formatDay(until)}`;

type TipProps = { active?: boolean; payload?: readonly { payload?: Bucket }[]; currency: string };

function Tip({ active, payload, currency }: TipProps) {
  const bucket = payload?.[0]?.payload;
  if (!active || !bucket) return null;
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2 text-sm">
      <p className="font-semibold tabular-nums">{formatMoney(bucket.volume, currency)}</p>
      <p className="text-muted">{bucketName(bucket)}</p>
      <p className="mt-1 tabular-nums">
        {bucket.successful} {bucket.successful === 1 ? 'payment' : 'payments'}
      </p>
      {bucket.refunded > 0 && (
        <p className="tabular-nums">{formatMoney(bucket.refunded, currency)} refunded</p>
      )}
    </div>
  );
}

export function VolumeChart({ days, currency }: Pick<Overview, 'days' | 'currency'>) {
  const buckets = toBuckets(days);
  const period = buckets.length < days.length ? 'week' : 'day';
  const axis = { stroke: 'var(--muted)', fontSize: 12, tickLine: false, axisLine: false } as const;
  return (
    <div className="grid gap-3">
      <div className="h-64" role="group" aria-label={`Payment volume per ${period}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={buckets} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="date"
              tickFormatter={(value: string) => formatDay(value)}
              minTickGap={32}
              {...axis}
            />
            <YAxis
              width={56}
              tickCount={4}
              tickFormatter={(value: number) => formatMoneyShort(value, currency)}
              {...axis}
            />
            <Tooltip
              isAnimationActive={false}
              cursor={{ fill: 'var(--line)', opacity: 0.5 }}
              content={(props) => (
                <Tip {...(props as Omit<TipProps, 'currency'>)} currency={currency} />
              )}
            />
            <Bar
              dataKey="volume"
              fill="var(--accent)"
              radius={[3, 3, 0, 0]}
              maxBarSize={28}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="text-sm">
        <summary className="w-fit cursor-pointer font-medium text-muted hover:text-ink">
          Show these figures as a table
        </summary>
        <div
          className="mt-3 max-h-72 overflow-auto"
          tabIndex={0}
          role="region"
          aria-label="Figures"
        >
          <table className="w-full text-left tabular-nums">
            <thead className="text-muted">
              <tr>
                <th className="py-1.5 pr-4 font-medium">Period</th>
                <th className="py-1.5 pr-4 text-right font-medium">Volume</th>
                <th className="py-1.5 pr-4 text-right font-medium">Payments</th>
                <th className="py-1.5 text-right font-medium">Refunded</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {buckets.map((bucket) => (
                <tr key={bucket.date}>
                  <td className="py-1.5 pr-4">{bucketName(bucket)}</td>
                  <td className="py-1.5 pr-4 text-right">{formatMoney(bucket.volume, currency)}</td>
                  <td className="py-1.5 pr-4 text-right">{bucket.successful}</td>
                  <td className="py-1.5 text-right">{formatMoney(bucket.refunded, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
