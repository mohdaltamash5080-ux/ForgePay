'use client';

import type { TransactionRow } from '@forgepay/contracts';
import { Download } from 'lucide-react';
import { RangeFilter } from '@/components/range-filter';
import { SearchBox } from '@/components/search-box';
import { STATUS } from '@/components/status';
import { buttonClass, EmptyState, FilterSelect, PageHeader } from '@/components/ui';
import { browserTimeZone } from '@/lib/date-range';
import { METHOD_NAMES } from '@/lib/format';
import { useMerchant } from '@/lib/session';
import { toQuery, useFilters } from '@/lib/use-filters';
import { usePages } from '@/lib/use-pages';
import { ListPanel } from '@/components/list-panel';
import { TransactionTable } from '../transaction-table';

const STATUSES = [
  'CAPTURED',
  'PENDING',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
] as const;

export default function TransactionsPage() {
  const { apiBase } = useMerchant();
  const { get, setFilters } = useFilters();
  const range = get('from') && get('to') ? { from: get('from'), to: get('to') } : null;
  const chosen = { status: get('status'), method: get('method'), q: get('q') };
  const filters = { ...chosen, ...range, ...(range && { timeZone: browserTimeZone() }) };
  const query = toQuery(filters);
  const pages = usePages<TransactionRow>(`/payments${query}`);

  return (
    <>
      <PageHeader title="Transactions">
        <a
          href={`/api/internal${apiBase}/payments.csv${query}`}
          download
          className={buttonClass({ variant: 'secondary', size: 'small' })}
        >
          <Download aria-hidden="true" className="size-4" />
          Export CSV
        </a>
      </PageHeader>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          label="Search customer, item or ID"
          value={chosen.q}
          onSearch={(q) => setFilters({ q })}
        />
        <RangeFilter
          allowAll
          value={range}
          onChange={(value) => setFilters({ from: value?.from, to: value?.to })}
        />
        <FilterSelect
          label="Status"
          value={chosen.status}
          onChange={(event) => setFilters({ status: event.target.value })}
        >
          <option value="">Any status</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {STATUS[status].label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          label="Method"
          value={chosen.method}
          onChange={(event) => setFilters({ method: event.target.value })}
        >
          <option value="">Any method</option>
          {Object.entries(METHOD_NAMES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </FilterSelect>
      </div>
      <ListPanel
        pages={pages}
        name="transactions"
        empty={
          query ? (
            <EmptyState title="Nothing matches these filters">
              Try a wider date range or clear the search.
            </EmptyState>
          ) : (
            <EmptyState title="No payments yet">
              Create a test payment from the overview page to see it here.
            </EmptyState>
          )
        }
      >
        {(items) => <TransactionTable rows={items} />}
      </ListPanel>
    </>
  );
}
