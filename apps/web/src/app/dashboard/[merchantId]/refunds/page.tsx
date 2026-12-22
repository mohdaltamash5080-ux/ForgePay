'use client';

import type { RefundRow } from '@forgepay/contracts';
import Link from 'next/link';
import { StatusBadge } from '@/components/status';
import { EmptyState, FilterSelect, PageHeader } from '@/components/ui';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useMerchant } from '@/lib/session';
import { toQuery, useFilters } from '@/lib/use-filters';
import { usePages } from '@/lib/use-pages';
import { ListPanel } from '@/components/list-panel';
import { tableClass } from '@/components/table';

export default function RefundsPage() {
  const { home } = useMerchant();
  const { get, setFilters } = useFilters();
  const status = get('status');
  const pages = usePages<RefundRow>(`/refunds${toQuery({ status })}`);

  return (
    <>
      <PageHeader title="Refunds">
        <FilterSelect
          label="Status"
          value={status}
          onChange={(event) => setFilters({ status: event.target.value })}
        >
          <option value="">Any status</option>
          <option value="SUCCEEDED">Succeeded</option>
          <option value="PENDING">Pending</option>
          <option value="FAILED">Failed</option>
        </FilterSelect>
      </PageHeader>
      <ListPanel
        pages={pages}
        name="refunds"
        empty={
          <EmptyState title={status ? 'No refunds with this status' : 'No refunds yet'}>
            To refund a payment, open it from the transactions page.
          </EmptyState>
        }
      >
        {(items) => (
          <table className="w-full text-sm">
            <thead className={tableClass.head}>
              <tr>
                <th>Customer</th>
                <th className="hidden sm:table-cell">Status</th>
                <th className="hidden md:table-cell">Date</th>
                <th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody className={tableClass.body}>
              {items.map((refund) => (
                <tr key={refund.id} className="relative hover:bg-line/30">
                  <td className="w-full max-w-0">
                    <Link
                      href={`${home}/payments/${refund.paymentId}`}
                      className="block truncate font-medium after:absolute after:inset-0"
                    >
                      {refund.customer?.name ?? refund.customer?.email ?? 'Guest'}
                    </Link>
                    <span className="block truncate text-muted">
                      {refund.reason ?? 'No reason given'}
                    </span>
                    <span className="mt-1 block sm:hidden">
                      <StatusBadge status={refund.status} />
                    </span>
                  </td>
                  <td className="hidden sm:table-cell sm:pr-10!">
                    <StatusBadge status={refund.status} />
                  </td>
                  <td className="hidden whitespace-nowrap text-muted md:table-cell">
                    {formatDateTime(refund.createdAt)}
                  </td>
                  <td className="text-right font-medium whitespace-nowrap tabular-nums">
                    {formatMoney(refund.amount, refund.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ListPanel>
    </>
  );
}
