'use client';

import type { DeliveryRow, WebhookBody } from '@forgepay/contracts';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { OneTimeSecret } from '@/components/copy-value';
import { Dialog } from '@/components/dialog';
import { StatusBadge } from '@/components/status';
import { Button, EmptyState, ErrorState, FilterSelect, Skeleton } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { useData, useMerchant } from '@/lib/session';
import { useChange } from '@/lib/use-change';
import { toQuery, useFilters } from '@/lib/use-filters';
import { usePages } from '@/lib/use-pages';
import { ListPanel } from '@/components/list-panel';
import { tableClass } from '@/components/table';
import { WebhookDialog } from '../webhook-form';
import { DeliveryDialog } from './delivery-dialog';

export default function WebhookPage() {
  const { webhookId } = useParams<{ webhookId: string }>();
  const { home } = useMerchant();
  const { data, error, refetch } = useData<WebhookBody>(`/webhooks/${webhookId}`);
  return (
    <>
      <Link
        href={`${home}/webhooks`}
        className="inline-flex items-center gap-2 justify-self-start text-sm font-medium text-muted hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Webhooks
      </Link>
      {!data && error && <ErrorState message={error.message} onRetry={() => void refetch()} />}
      {!data && !error && (
        <div role="status" aria-label="Loading webhook">
          <Skeleton className="h-60" />
        </div>
      )}
      {data && (
        <>
          <Heading webhook={data} />
          <Deliveries webhook={data} />
        </>
      )}
    </>
  );
}

function Heading({ webhook }: { webhook: WebhookBody }) {
  const { merchant } = useMerchant();
  const { id, url, events, enabled, disabledReason } = webhook;
  const [dialog, setDialog] = useState<'edit' | 'secret' | 'off' | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const close = (open: boolean) => !open && setDialog(null);
  const path = `/webhooks/${id}`;

  const test = useChange<DeliveryRow>(
    () => ({ path: `${path}/test` }),
    () => toast.success('Test event sent. The result appears below.'),
  );
  const toggle = useChange<WebhookBody>(
    () => ({ path, method: 'PATCH', body: { enabled: !enabled } }),
    (saved) => {
      setDialog(null);
      toast.success(saved.enabled ? 'Webhook switched on' : 'Webhook switched off');
    },
  );
  const rotate = useChange<{ secret: string }>(
    () => ({ path: `${path}/rotate-secret` }),
    (made) => setSecret(made.secret),
  );
  const problem = test.error ?? (enabled ? null : toggle.error);

  return (
    <header className="grid gap-4">
      <div className="grid gap-2">
        <h1 className="text-2xl font-bold tracking-tight break-all">{url}</h1>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <StatusBadge status={enabled ? 'ACTIVE' : 'DISABLED'} />
          <span className="text-muted">Sends {events.join(', ')}</span>
        </p>
      </div>
      {disabledReason === 'FAILING' && (
        <p className="max-w-prose rounded-md bg-warning-tint px-3 py-2.5 text-sm">
          <strong className="font-semibold">ForgePay switched this webhook off.</strong> Nothing
          arrived for at least 5 days. Check your server, then switch it on again. Events from the
          time it was off are not sent.
        </p>
      )}
      {merchant.role === 'OWNER' && (
        <div className="flex flex-wrap gap-2">
          <Button size="small" disabled={!enabled || test.isPending} onClick={() => test.mutate()}>
            Send test event
          </Button>
          <Button variant="secondary" size="small" onClick={() => setDialog('edit')}>
            Edit
          </Button>
          <Button variant="secondary" size="small" onClick={() => setDialog('secret')}>
            New signing secret
          </Button>
          <Button
            variant="ghost"
            size="small"
            disabled={toggle.isPending}
            onClick={() => (enabled ? setDialog('off') : toggle.mutate())}
          >
            {enabled ? 'Switch off' : 'Switch on'}
          </Button>
        </div>
      )}
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem.message}
        </p>
      )}
      <WebhookDialog open={dialog === 'edit'} onOpenChange={close} webhook={webhook} />
      <ConfirmDialog
        open={dialog === 'secret' && !secret}
        onOpenChange={close}
        title="Make a new signing secret?"
        description="The old one stops at once. Until you update your server it will refuse our messages, but ForgePay sends those again."
        action="Make new secret"
        pending={rotate.isPending}
        error={rotate.error}
        onConfirm={() => rotate.mutate()}
      />
      <Dialog
        open={secret !== null}
        onOpenChange={(open) => {
          if (open) return;
          setSecret(null);
          setDialog(null);
        }}
        title="Your signing secret"
      >
        <OneTimeSecret name="signing secret" value={secret ?? ''} />
      </Dialog>
      <ConfirmDialog
        open={dialog === 'off'}
        onOpenChange={close}
        title="Switch off this webhook?"
        description="Events that happen while it is off are never sent to it. You can switch it on again."
        action="Switch off"
        pending={toggle.isPending}
        error={toggle.error}
        onConfirm={() => toggle.mutate()}
      />
    </header>
  );
}

function outcome({ status, errorMessage, responseStatus, scheduledFor }: DeliveryRow): string {
  if (status === 'PENDING') return `Due ${formatDateTime(scheduledFor)}`;
  return errorMessage ?? `The server answered with status ${responseStatus}`;
}

function Deliveries({ webhook }: { webhook: WebhookBody }) {
  const { get, setFilters } = useFilters();
  const status = get('status');
  const [opened, setOpened] = useState<string | null>(null);
  const pages = usePages<DeliveryRow>(
    `/webhooks/${webhook.id}/deliveries${toQuery({ status })}`,
    4_000,
  );
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold tracking-tight">Delivery history</h2>
        <FilterSelect
          label="Result"
          value={status}
          onChange={(event) => setFilters({ status: event.target.value })}
        >
          <option value="">Any result</option>
          <option value="SUCCEEDED">Succeeded</option>
          <option value="FAILED">Failed, trying again</option>
          <option value="DEAD">Gave up</option>
          <option value="PENDING">Waiting</option>
        </FilterSelect>
      </div>
      <ListPanel
        pages={pages}
        name="deliveries"
        empty={
          <EmptyState title={status ? 'No deliveries with this result' : 'Nothing sent yet'}>
            {!status && 'Send a test event, or make a test payment from the overview.'}
          </EmptyState>
        }
      >
        {(items) => (
          <table className="w-full text-sm">
            <thead className={tableClass.head}>
              <tr>
                <th>Event</th>
                <th className="hidden sm:table-cell">Result</th>
                <th className="hidden text-right whitespace-nowrap md:table-cell">Attempt</th>
                <th className="text-right">Time</th>
              </tr>
            </thead>
            <tbody className={tableClass.body}>
              {items.map((row) => (
                <tr key={row.id} className="relative hover:bg-line/30">
                  <td className="w-full max-w-0">
                    <button
                      type="button"
                      onClick={() => setOpened(row.id)}
                      className="block max-w-full truncate font-medium after:absolute after:inset-0"
                    >
                      {row.eventType}
                    </button>
                    <span className="block text-muted sm:truncate">{outcome(row)}</span>
                    <span className="mt-1 block sm:hidden">
                      <StatusBadge status={row.status} />
                    </span>
                  </td>
                  <td className="hidden sm:table-cell sm:pr-10!">
                    <StatusBadge status={row.status} />
                  </td>
                  <td className="hidden text-right tabular-nums md:table-cell">
                    {row.attemptNumber}
                  </td>
                  <td className="text-right whitespace-nowrap text-muted">
                    {formatDateTime(row.finishedAt ?? row.scheduledFor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ListPanel>
      <DeliveryDialog
        deliveryId={opened}
        canResend={webhook.enabled}
        onClose={() => setOpened(null)}
      />
    </div>
  );
}
