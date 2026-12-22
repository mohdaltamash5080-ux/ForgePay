'use client';

import type { CustomerRow } from '@forgepay/contracts';
import Link from 'next/link';
import { SearchBox } from '@/components/search-box';
import { EmptyState, PageHeader } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import { useMerchant } from '@/lib/session';
import { toQuery, useFilters } from '@/lib/use-filters';
import { usePages } from '@/lib/use-pages';
import { ListPanel } from '@/components/list-panel';
import { tableClass } from '@/components/table';

export default function CustomersPage() {
  const { home, merchant } = useMerchant();
  const { get, setFilters } = useFilters();
  const q = get('q');
  const pages = usePages<CustomerRow>(`/customers${toQuery({ q })}`);

  return (
    <>
      <PageHeader title="Customers">
        <SearchBox label="Search name or email" value={q} onSearch={(q) => setFilters({ q })} />
      </PageHeader>
      <ListPanel
        pages={pages}
        name="customers"
        empty={
          <EmptyState title={q ? 'Nobody matches that search' : 'No customers yet'}>
            {!q && 'Customers are saved when an order includes their email address.'}
          </EmptyState>
        }
      >
        {(items) => (
          <table className="w-full text-sm">
            <thead className={tableClass.head}>
              <tr>
                <th>Customer</th>
                <th className="hidden text-right whitespace-nowrap sm:table-cell">
                  Successful payments
                </th>
                <th className="text-right whitespace-nowrap">Paid, after refunds</th>
              </tr>
            </thead>
            <tbody className={tableClass.body}>
              {items.map((customer) => (
                <tr key={customer.id} className="relative hover:bg-line/30">
                  <td className="w-full max-w-0">
                    <Link
                      href={`${home}/payments${toQuery({ q: customer.email })}`}
                      className="block truncate font-medium after:absolute after:inset-0"
                    >
                      {customer.name ?? customer.email}
                    </Link>
                    {customer.name && (
                      <span className="block truncate text-muted">{customer.email}</span>
                    )}
                  </td>
                  <td className="hidden text-right tabular-nums sm:table-cell">
                    {customer.payments}
                  </td>
                  <td className="text-right font-medium tabular-nums">
                    {customer.paid.length === 0
                      ? formatMoney(0, merchant.defaultCurrency)
                      : customer.paid.map(({ currency, amount }) => (
                          <span key={currency} className="block">
                            {formatMoney(amount, currency)}
                          </span>
                        ))}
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
