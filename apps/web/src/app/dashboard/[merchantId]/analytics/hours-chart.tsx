'use client';

import type { Analytics } from '@forgepay/contracts';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Hour = Analytics['hours'][number];
const clock = (hour: number) => `${String(hour % 24).padStart(2, '0')}:00`;

type TipProps = { active?: boolean; payload?: readonly { payload?: Hour }[] };
function Tip({ active, payload }: TipProps) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2 text-sm">
      <p className="font-semibold">
        {row.payments} {row.payments === 1 ? 'payment' : 'payments'}
      </p>
      <p className="text-muted">
        {clock(row.hour)} to {clock(row.hour + 1)}
      </p>
    </div>
  );
}

export function HoursChart({ hours }: { hours: Hour[] }) {
  const axis = { stroke: 'var(--muted)', fontSize: 12, tickLine: false, axisLine: false } as const;
  const total = hours.reduce((sum, row) => sum + row.payments, 0);
  if (total === 0) return <p className="text-sm text-muted">No successful payments yet.</p>;
  const busiest = hours.reduce((best, row) => (row.payments > best.payments ? row : best));
  return (
    <div className="grid gap-3">
      <div className="h-56" role="group" aria-label="Payments per hour of the day">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={hours} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="hour" tickFormatter={clock} interval={5} {...axis} />
            <YAxis width={28} allowDecimals={false} tickCount={4} {...axis} />
            <Tooltip
              isAnimationActive={false}
              cursor={{ fill: 'var(--line)', opacity: 0.5 }}
              content={(props) => <Tip {...(props as TipProps)} />}
            />
            <Bar
              dataKey="payments"
              fill="var(--accent)"
              radius={[3, 3, 0, 0]}
              maxBarSize={20}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-sm">
        The busiest hour starts at {clock(busiest.hour)}, with {busiest.payments} of {total}{' '}
        payments.
      </p>
    </div>
  );
}
