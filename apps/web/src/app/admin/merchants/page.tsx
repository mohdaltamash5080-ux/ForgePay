'use client';

import type { AdminMerchantRow } from '@forgepay/contracts';
import Link from 'next/link';
import { ListPanel } from '@/components/list-panel';
import { SearchBox } from '@/components/search-box';
import { StatusBadge } from '@/components/status';
import { tableClass } from '@/components/table';
import { EmptyState, FilterSelect, PageHeader } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import { toQuery, useFilters } from '@/lib/use-filters';
import { usePages } from '@/lib/use-pages';

export default function MerchantsPage() {
  const { get, setFilters } = useFilters();
  const [q, status] = [get('q'), get('status')];
  const pages = usePages<AdminMerchantRow>(`/merchants${toQuery({ q, status })}`);
  return (
    <>
      <PageHeader title="Merchants">
        <SearchBox label="Name, email or ID" value={q} onSearch={(q) => setFilters({ q })} />
        <FilterSelect
          label="Status"
          value={status}
          onChange={(event) => setFilters({ status: event.target.value })}
        >
          <option value="">Any status</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
        </FilterSelect>
      </PageHeader>
      <ListPanel
        pages={pages}
        name="merchants"
        empty={<EmptyState title={q || status ? 'No business matches' : 'No businesses yet'} />}
      >
        {(items) => (
          <table className="w-full text-sm">
            <thead className={tableClass.head}>
              <tr>
                <th>Business</th>
                <th className="hidden sm:table-cell">Status</th>
                <th className="hidden text-right whitespace-nowrap md:table-cell">
                  Payments, 30 days
                </th>
                <th className="text-right whitespace-nowrap">Volume, 30 days</th>
              </tr>
            </thead>
            <tbody className={tableClass.body}>
              {items.map((merchant) => (
                <tr key={merchant.id} className="relative hover:bg-line/30">
                  <td className="w-full max-w-0">
                    <Link
                      href={`/admin/merchants/${merchant.id}`}
                      className="block truncate font-medium after:absolute after:inset-0"
                    >
                      {merchant.name}
                    </Link>
                    <span className="block truncate text-muted">{worries(merchant)}</span>
                    <span className="mt-1 block sm:hidden">
                      <StatusBadge status={merchant.status} />
                    </span>
                  </td>
                  <td className="hidden sm:table-cell sm:pr-10!">
                    <StatusBadge status={merchant.status} />
                  </td>
                  <td className="hidden text-right tabular-nums md:table-cell">
                    {merchant.payments}
                  </td>
                  <td className="text-right font-medium whitespace-nowrap tabular-nums">
                    {merchant.volume.length === 0
                      ? 'None'
                      : merchant.volume.map(({ currency, amount }) => (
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

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

function worries({ openDisputes, openRiskFlags }: AdminMerchantRow): string {
  const parts = [
    openDisputes > 0 && plural(openDisputes, 'open dispute'),
    openRiskFlags > 0 && plural(openRiskFlags, 'open risk flag'),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'Nothing open';
}
