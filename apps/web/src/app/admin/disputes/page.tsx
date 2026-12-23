'use client';

import type { AdminDisputeRow } from '@forgepay/contracts';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Dialog } from '@/components/dialog';
import { DISPUTE_REASONS_TEXT } from '@/components/dispute';
import { ListPanel } from '@/components/list-panel';
import { StatusBadge } from '@/components/status';
import { Button, EmptyState, Field, FilterSelect, Notice, PageHeader } from '@/components/ui';
import { RequestError } from '@/lib/api';
import { formatDateTime, formatMoney, parseAmount } from '@/lib/format';
import { useChange } from '@/lib/use-change';
import { toQuery, useFilters } from '@/lib/use-filters';
import { usePages } from '@/lib/use-pages';

export default function DisputesPage() {
  const { get, setFilters } = useFilters();
  const status = get('status');
  const pages = usePages<AdminDisputeRow>(`/disputes${toQuery({ status })}`);
  const [creating, setCreating] = useState(false);
  const [deciding, setDeciding] = useState<AdminDisputeRow | null>(null);
  return (
    <>
      <PageHeader title="Disputes">
        <FilterSelect
          label="Status"
          value={status}
          onChange={(event) => setFilters({ status: event.target.value })}
        >
          <option value="">Any status</option>
          <option value="OPEN">Open</option>
          <option value="WON">Merchant won</option>
          <option value="LOST">Customer won</option>
        </FilterSelect>
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden="true" className="size-4" />
          Simulate a dispute
        </Button>
      </PageHeader>
      <p className="max-w-prose text-muted">
        A customer asks their bank for the money back. Here you play the bank: open a dispute, then
        decide who is right. The money is held in between.
      </p>
      <ListPanel
        pages={pages}
        name="disputes"
        empty={
          <EmptyState title={status ? 'No disputes with this status' : 'No disputes yet'}>
            {!status && 'Simulate one to see how a business experiences it.'}
          </EmptyState>
        }
      >
        {(items) => (
          <ul className="divide-y divide-line">
            {items.map((dispute) => (
              <li
                key={dispute.id}
                className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 py-4"
              >
                <div className="grid min-w-0 flex-1 basis-72 gap-1 text-sm">
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-base font-semibold tabular-nums">
                      {formatMoney(dispute.amount, dispute.currency)}
                    </span>
                    <StatusBadge status={dispute.status} />
                  </p>
                  <p>
                    {DISPUTE_REASONS_TEXT[dispute.reason]}. Paid to{' '}
                    <Link
                      href={`/admin/merchants/${dispute.merchant.id}`}
                      className="font-medium text-accent underline underline-offset-4"
                    >
                      {dispute.merchant.name}
                    </Link>
                    .
                  </p>
                  <p className="text-muted">
                    Opened {formatDateTime(dispute.createdAt)}
                    {dispute.resolvedAt && `, decided ${formatDateTime(dispute.resolvedAt)}`}.
                    Payment <span className="break-all">{dispute.paymentId}</span>
                  </p>
                </div>
                {dispute.status === 'OPEN' && (
                  <Button
                    variant="secondary"
                    size="small"
                    aria-label={`Decide the dispute about ${dispute.paymentId}`}
                    onClick={() => setDeciding(dispute)}
                  >
                    Decide
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </ListPanel>
      <NewDispute open={creating} onClose={() => setCreating(false)} />
      <Decide dispute={deciding} onClose={() => setDeciding(null)} />
    </>
  );
}

function Decide({ dispute, onClose }: { dispute: AdminDisputeRow | null; onClose: () => void }) {
  const decide = useChange<unknown, 'WON' | 'LOST'>(
    (outcome) => ({ path: `/disputes/${dispute!.id}/resolve`, body: { outcome } }),
    () => {
      onClose();
      toast.success('Dispute decided');
    },
  );
  return (
    <Dialog
      open={dispute !== null}
      onOpenChange={(open) => {
        if (open) return;
        decide.reset();
        onClose();
      }}
      title="Who is right?"
      description="This is final. If the customer wins, the money leaves the business's balance."
    >
      {decide.error && <Notice tone="danger">{decide.error.message}</Notice>}
      <div className="grid gap-2 sm:grid-cols-2">
        <Button
          variant="secondary"
          disabled={decide.isPending}
          onClick={() => decide.mutate('LOST')}
        >
          The customer
        </Button>
        <Button
          variant="secondary"
          disabled={decide.isPending}
          onClick={() => decide.mutate('WON')}
        >
          The business
        </Button>
      </div>
    </Dialog>
  );
}

function NewDispute({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [amountError, setAmountError] = useState<string>();
  const create = useChange<unknown, object>(
    (body) => ({ path: '/disputes', body }),
    () => {
      onClose();
      toast.success('Dispute opened');
    },
  );
  const fields = create.error instanceof RequestError ? create.error.fields : {};
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = String(form.get('amount')).trim();
    const amount = text ? parseAmount(text) : undefined;
    setAmountError(amount === null ? 'Enter an amount such as 499 or 499.50' : undefined);
    if (amount === null) return;
    create.mutate({
      paymentId: String(form.get('paymentId')),
      reason: form.get('reason'),
      ...(amount !== undefined && { amount }),
    });
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        create.reset();
        setAmountError(undefined);
        onClose();
      }}
      title="Simulate a dispute"
      description="Use the ID of a captured payment. You find it on the payment's page in a business's dashboard."
    >
      <form method="post" onSubmit={submit} noValidate className="grid gap-4">
        {create.error && Object.keys(fields).length === 0 && (
          <Notice tone="danger">{create.error.message}</Notice>
        )}
        <Field name="paymentId" label="Payment ID" placeholder="pay_…" error={fields.paymentId} />
        <div className="grid gap-1.5">
          <label htmlFor="reason" className="text-sm font-medium">
            What the customer says
          </label>
          <select
            id="reason"
            name="reason"
            className="min-h-11 rounded-md border border-line bg-surface px-3"
          >
            <option value="NOT_RECOGNISED">I do not recognise this payment</option>
            <option value="NOT_RECEIVED">It never arrived</option>
            <option value="NOT_AS_DESCRIBED">It is not what was promised</option>
            <option value="CHARGED_TWICE">I paid twice</option>
          </select>
        </div>
        <Field
          name="amount"
          label="Amount (optional)"
          inputMode="decimal"
          hint="Leave empty for everything that was not refunded."
          error={amountError ?? fields.amount}
        />
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Opening dispute…' : 'Open dispute'}
        </Button>
      </form>
    </Dialog>
  );
}
