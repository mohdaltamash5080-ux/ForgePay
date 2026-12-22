'use client';

import type { AuditLogRow } from '@forgepay/contracts';
import { ListPanel } from '@/components/list-panel';
import { SearchBox } from '@/components/search-box';
import { EmptyState, FilterSelect, PageHeader } from '@/components/ui';
import { formatDateTime, formatTime } from '@/lib/format';
import { toQuery, useFilters } from '@/lib/use-filters';
import { usePages } from '@/lib/use-pages';

const GROUPS = [
  ['auth', 'Logins and accounts'],
  ['merchant', 'Businesses'],
  ['api_key', 'API keys'],
  ['webhook', 'Webhooks'],
  ['payment_link', 'Payment links'],
  ['refund', 'Refunds'],
  ['dispute', 'Disputes'],
  ['risk_flag', 'Risk flags'],
] as const;

/** "api_key.created" becomes "API key created". */
function nameOf(action: string) {
  const text = action
    .replace(/[._]/g, ' ')
    .replace(/^api/, 'API')
    .replace(/^auth /, '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export default function AuditPage() {
  const { get, setFilters } = useFilters();
  const [q, action] = [get('q'), get('action')];
  const pages = usePages<AuditLogRow>(`/audit-logs${toQuery({ q, action })}`);
  return (
    <>
      <PageHeader title="Audit log">
        <SearchBox label="Exact email or ID" value={q} onSearch={(q) => setFilters({ q })} />
        <FilterSelect
          label="Kind"
          value={action}
          onChange={(event) => setFilters({ action: event.target.value })}
        >
          <option value="">Everything</option>
          {GROUPS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </FilterSelect>
      </PageHeader>
      <p className="max-w-prose text-muted">
        Who did what, and when. The database refuses to change or delete these entries.
      </p>
      <ListPanel
        pages={pages}
        name="entries"
        empty={<EmptyState title={q || action ? 'Nothing matches' : 'Nothing has happened yet'} />}
      >
        {(items) => (
          <ul className="divide-y divide-line text-sm">
            {items.map((log) => (
              <li key={log.id} className="grid gap-1 px-5 py-3 sm:grid-cols-[1fr_auto] sm:gap-x-6">
                <div className="min-w-0">
                  <p>
                    <span className="font-semibold">{nameOf(log.action)}</span>{' '}
                    <span className="break-words text-muted">
                      by {log.actor?.email ?? 'a visitor or an API key'}
                      {log.merchant && `, at ${log.merchant.name}`}
                    </span>
                  </p>
                  <Details log={log} />
                </div>
                <p className="text-muted sm:text-right">
                  <time dateTime={log.createdAt} title={formatTime(log.createdAt)}>
                    {formatDateTime(log.createdAt)}
                  </time>
                  {log.ipAddress && <span className="block break-all">from {log.ipAddress}</span>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </ListPanel>
    </>
  );
}

function Details({ log }: { log: AuditLogRow }) {
  const facts = Object.entries(log.metadata);
  if (facts.length === 0 && !log.targetId) return null;
  const show = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));
  return (
    <p className="break-words text-muted">
      {[
        ...(log.targetId ? [log.targetId] : []),
        ...facts.map(([name, value]) => `${name}: ${show(value)}`),
      ].join('; ')}
    </p>
  );
}
