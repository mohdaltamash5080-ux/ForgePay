'use client';

import type { SystemHealth } from '@forgepay/contracts';
import { Check, CircleAlert } from 'lucide-react';
import { type ReactNode } from 'react';
import { toast } from 'sonner';
import { tableClass } from '@/components/table';
import { Button, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { formatDateTime, formatTime } from '@/lib/format';
import { useData } from '@/lib/session';
import { useChange } from '@/lib/use-change';

const QUEUE_NAMES: Record<string, string> = {
  email: 'Email',
  payments: 'Payment timers',
  webhooks: 'Webhooks',
  maintenance: 'Regular checks',
};
const ISSUES: Record<string, string> = {
  LEDGER_CAPTURE_MISMATCH: 'The ledger has a different amount for the payment',
  LEDGER_REFUND_MISMATCH: 'The ledger has a different amount for the refunds',
  LEDGER_DISPUTE_MISMATCH: 'The ledger has a different amount for the dispute',
  PROVIDER_CAPTURE_MISMATCH: 'The provider has a different amount for the payment',
  PROVIDER_REFUND_MISMATCH: 'The provider has a different amount for the refunds',
};
/** The worker reports every 15 seconds, so two minutes of silence is too long. */
const WORKER_SILENCE_MS = 120_000;

export default function HealthPage() {
  const { data, error, refetch } = useData<SystemHealth>('/health');
  const reconcile = useChange<unknown>(
    () => ({ path: '/reconciliation' }),
    () => toast.success('Comparing the records. This can take a minute.'),
  );
  return (
    <>
      <PageHeader title="System health">
        <Button
          variant="secondary"
          disabled={reconcile.isPending}
          onClick={() => reconcile.mutate()}
        >
          Compare records now
        </Button>
      </PageHeader>
      {reconcile.error && (
        <p role="alert" className="text-sm text-danger">
          {reconcile.error.message}
        </p>
      )}
      {!data && error && <ErrorState message={error.message} onRetry={() => void refetch()} />}
      {!data && !error && (
        <div role="status" aria-label="Loading system health">
          <Skeleton className="h-80" />
        </div>
      )}
      {data && <Health data={data} />}
    </>
  );
}

function CheckRow({ ok, name, children }: { ok: boolean; name: string; children: ReactNode }) {
  const Icon = ok ? Check : CircleAlert;
  return (
    <li className="flex items-start gap-3 px-5 py-3.5">
      <Icon
        aria-hidden="true"
        strokeWidth={2.5}
        className={`mt-0.5 size-4.5 shrink-0 ${ok ? 'text-success' : 'text-danger'}`}
      />
      <span className="grid gap-x-4 text-sm sm:grid-cols-[12rem_1fr]">
        <span className="font-semibold">
          {name}
          <span className="sr-only">{ok ? ', fine' : ', needs attention'}</span>
        </span>
        <span>{children}</span>
      </span>
    </li>
  );
}

function Health({ data }: { data: SystemHealth }) {
  const { database, redis, workerLastSeen, queues, webhooks, reconciliation } = data;
  const silence = workerLastSeen
    ? Date.parse(data.checkedAt) - Date.parse(workerLastSeen)
    : Infinity;
  const { lastRunAt, lastStatus, openIssues } = reconciliation;
  return (
    <>
      <section className="rounded-lg border border-line bg-surface">
        <h2 className="px-5 pt-4 pb-1 font-semibold">Right now</h2>
        <p className="px-5 pb-3 text-sm text-muted">Checked at {formatTime(data.checkedAt)}</p>
        <ul className="divide-y divide-line border-t border-line">
          <CheckRow ok={database.ok} name="Database">
            {database.ok ? `Answers in ${database.ms} ms` : 'Does not answer'}
          </CheckRow>
          <CheckRow ok={redis.ok} name="Redis">
            {redis.ok ? `Answers in ${redis.ms} ms` : 'Does not answer. Nobody can log in.'}
          </CheckRow>
          <CheckRow ok={silence < WORKER_SILENCE_MS} name="Background worker">
            {workerLastSeen
              ? `Last seen ${formatDateTime(workerLastSeen)}`
              : 'Has not reported yet'}
          </CheckRow>
          <CheckRow ok={webhooks.overdue === 0} name="Webhooks">
            {webhooks.waiting} waiting, {webhooks.overdue} late, {webhooks.gaveUpLastDay} given up
            in the last day
          </CheckRow>
          <CheckRow ok={openIssues.length === 0 && lastStatus !== 'FAILED'} name="Money records">
            {openIssues.length > 0
              ? `${openIssues.length} differences to look into`
              : lastRunAt
                ? `Payments, ledger and provider agreed on ${formatDateTime(lastRunAt)}`
                : 'Not compared yet'}
            {lastStatus === 'FAILED' && '. The last comparison did not finish'}
          </CheckRow>
        </ul>
      </section>

      {openIssues.length > 0 && (
        <section className="rounded-lg border border-line bg-surface">
          <h2 className="px-5 py-4 font-semibold">Differences in the money records</h2>
          <ul className="divide-y divide-line border-t border-line text-sm">
            {openIssues.map((issue) => (
              <li key={issue.id} className="grid gap-0.5 px-5 py-3">
                <span className="font-medium">{ISSUES[issue.kind] ?? issue.kind}</span>
                <span className="break-all text-muted">
                  {issue.merchant.name}, payment {issue.paymentId}. Expected {issue.expected}, found{' '}
                  {issue.actual} (smallest unit).
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <h2 className="px-5 py-4 font-semibold">Background jobs</h2>
        {queues ? (
          <table className="w-full text-sm tabular-nums">
            <thead className={tableClass.head}>
              <tr>
                <th>Kind</th>
                <th className="text-right">Waiting</th>
                <th className="hidden text-right sm:table-cell">Running</th>
                <th className="text-right">Later</th>
                <th className="text-right">Failed</th>
              </tr>
            </thead>
            <tbody className={tableClass.body}>
              {Object.entries(queues).map(([name, { waiting, active, delayed, failed }]) => (
                <tr key={name}>
                  <td className="font-medium">{QUEUE_NAMES[name] ?? name}</td>
                  <td className="text-right">{waiting}</td>
                  <td className="hidden text-right sm:table-cell">{active}</td>
                  <td className="text-right">{delayed}</td>
                  <td className="text-right">{failed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="px-5 pb-5 text-sm text-muted">Not available without Redis.</p>
        )}
      </section>
    </>
  );
}
