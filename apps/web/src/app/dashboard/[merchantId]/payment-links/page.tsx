'use client';

import type { PaymentLinkBody } from '@forgepay/contracts';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { CopyButton } from '@/components/copy-value';
import { StatusBadge } from '@/components/status';
import { Button, EmptyState, PageHeader } from '@/components/ui';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useChange } from '@/lib/use-change';
import { usePages } from '@/lib/use-pages';
import { ListPanel } from '@/components/list-panel';
import { NewLinkDialog } from './new-link-dialog';

export default function PaymentLinksPage() {
  const pages = usePages<PaymentLinkBody>('/payment-links');
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader title="Payment links">
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden="true" className="size-4" />
          New link
        </Button>
      </PageHeader>
      <p className="max-w-prose text-muted">
        A page that takes a fixed payment. Send the address to customers in a message or an email.
        You do not need a website or any code.
      </p>
      <ListPanel
        pages={pages}
        name="payment links"
        empty={
          <EmptyState title="No payment links yet">
            Create one for a class, a ticket or an invoice.
          </EmptyState>
        }
      >
        {(items) => (
          <ul className="divide-y divide-line">
            {items.map((link) => (
              <LinkRow key={link.id} link={link} />
            ))}
          </ul>
        )}
      </ListPanel>
      <NewLinkDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

function LinkRow({ link }: { link: PaymentLinkBody }) {
  const { id, title, url, amount, currency, status, paymentsCount, maxPayments, expiresAt } = link;
  const isOff = status === 'DISABLED';
  const toggle = useChange<PaymentLinkBody>(
    () => ({ path: `/payment-links/${id}`, method: 'PATCH', body: { enabled: isOff } }),
    () => toast.success(isOff ? `${title} switched on` : `${title} switched off`),
  );
  const paid = maxPayments
    ? `${paymentsCount} of ${maxPayments} paid`
    : `${paymentsCount} ${paymentsCount === 1 ? 'payment' : 'payments'}`;
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 py-4">
      <div className="grid min-w-0 flex-1 basis-72 gap-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold">{title}</span>
          <StatusBadge status={status} />
        </p>
        <p className="text-sm">
          <span className="font-medium tabular-nums">{formatMoney(amount, currency)}</span>
          <span className="text-muted">
            , {paid}
            {expiresAt &&
              `, ${status === 'EXPIRED' ? 'ended' : 'ends'} ${formatDateTime(expiresAt)}`}
          </span>
        </p>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="justify-self-start text-sm break-all text-accent underline underline-offset-4"
        >
          {url}
        </a>
        {toggle.error && (
          <p role="alert" className="text-sm text-danger">
            {toggle.error.message}
          </p>
        )}
      </div>
      <div className="flex gap-2">
        <CopyButton value={url} label={`Copy the link for ${title}`} />
        {(isOff || status === 'ACTIVE') && (
          <Button
            variant="ghost"
            size="small"
            disabled={toggle.isPending}
            aria-label={`Switch ${isOff ? 'on' : 'off'} ${title}`}
            onClick={() => toggle.mutate()}
          >
            {isOff ? 'Switch on' : 'Switch off'}
          </Button>
        )}
      </div>
    </li>
  );
}
