'use client';

import type { TransactionRow } from '@forgepay/contracts';
import Link from 'next/link';
import { StatusBadge } from '@/components/status';
import { formatDateTime, formatMoney, METHOD_NAMES } from '@/lib/format';
import { useMerchant } from '@/lib/session';

export const tableClass = {
  head: 'border-y border-line text-left text-sm text-muted [&_th]:px-3 [&_th]:py-2.5 [&_th]:font-medium [&_th:first-child]:pl-5 [&_th:last-child]:pr-5',
  body: 'divide-y divide-line [&_td]:px-3 [&_td]:py-3 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5',
};

export function TransactionTable({ rows }: { rows: TransactionRow[] }) {
  const { home } = useMerchant();
  return (
    <table className="w-full text-sm">
      <thead className={tableClass.head}>
        <tr>
          <th>Customer</th>
          <th className="hidden sm:table-cell">Status</th>
          <th className="hidden md:table-cell">Method</th>
          <th className="hidden md:table-cell">Date</th>
          <th className="text-right">Amount</th>
        </tr>
      </thead>
      <tbody className={tableClass.body}>
        {rows.map((row) => (
          <tr key={row.id} className="relative hover:bg-line/30">
            <td className="w-full max-w-0">
              {/* The link stretches over the whole row. */}
              <Link
                href={`${home}/payments/${row.id}`}
                className="block truncate font-medium after:absolute after:inset-0"
              >
                {row.customer?.name ?? row.customer?.email ?? 'Guest'}
              </Link>
              <span className="hidden truncate text-muted sm:block">
                {row.description ?? row.id}
              </span>
              <span className="mt-1 block sm:hidden">
                <StatusBadge status={row.status} />
              </span>
            </td>
            <td className="hidden sm:table-cell sm:pr-10!">
              <StatusBadge status={row.status} />
            </td>
            <td className="hidden whitespace-nowrap md:table-cell md:pr-10!">
              {METHOD_NAMES[row.method]}
            </td>
            <td className="hidden whitespace-nowrap text-muted md:table-cell">
              {formatDateTime(row.createdAt)}
            </td>
            <td className="text-right font-medium whitespace-nowrap tabular-nums">
              {formatMoney(row.amount, row.currency)}
              <span className="block text-xs font-normal text-muted md:hidden">
                {formatDateTime(row.createdAt)}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
