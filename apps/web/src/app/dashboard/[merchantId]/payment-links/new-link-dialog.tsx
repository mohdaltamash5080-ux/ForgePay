'use client';

import type { PaymentLinkBody } from '@forgepay/contracts';
import { ExternalLink } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { CopyButton } from '@/components/copy-value';
import { Dialog } from '@/components/dialog';
import { Button, buttonClass, Field, Notice } from '@/components/ui';
import { RequestError } from '@/lib/api';
import { parseAmount } from '@/lib/format';
import { useMerchant } from '@/lib/session';
import { useChange } from '@/lib/use-change';

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

export function NewLinkDialog({ open, onOpenChange }: Props) {
  const { merchant } = useMerchant();
  const create = useChange<PaymentLinkBody, object>((body) => ({ path: '/payment-links', body }));
  const [local, setLocal] = useState<Record<string, string>>({});
  const remote = create.error instanceof RequestError ? create.error.fields : {};
  const fields: Record<string, string | undefined> = { ...remote, ...local };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name)).trim();
    const amount = parseAmount(text('amount'));
    const limit = text('maxPayments');
    // The link works until the end of the chosen day, where the merchant is.
    const end = text('endDate') ? new Date(`${text('endDate')}T23:59:59`) : null;
    const problems = {
      ...(amount === null && { amount: 'Enter an amount such as 499 or 499.50' }),
      ...(limit && !/^\d{1,7}$/.test(limit) && { maxPayments: 'Enter a whole number' }),
      ...(end && end < new Date() && { endDate: 'Choose today or later' }),
    };
    setLocal(problems);
    if (Object.keys(problems).length > 0) return;
    create.mutate({
      title: text('title'),
      amount,
      currency: merchant.defaultCurrency,
      ...(text('description') && { description: text('description') }),
      ...(limit && { maxPayments: Number(limit) }),
      ...(end && { expiresAt: end.toISOString() }),
    });
  }
  function change(next: boolean) {
    onOpenChange(next);
    if (!next) {
      create.reset();
      setLocal({});
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={change}
      title={create.data ? 'Your link is ready' : 'New payment link'}
      description={
        create.data
          ? 'Anyone who has this address can open it and pay.'
          : 'Customers cannot change the amount.'
      }
    >
      {create.data ? (
        <div className="grid gap-3">
          <code className="block rounded-md border border-line bg-page p-3 text-sm break-all">
            {create.data.url}
          </code>
          <div className="flex flex-wrap gap-2">
            <CopyButton value={create.data.url} label="Copy the link" />
            <a
              href={create.data.url}
              target="_blank"
              rel="noreferrer"
              className={buttonClass({ variant: 'secondary', size: 'small' })}
            >
              Open
              <ExternalLink aria-hidden="true" className="size-4" />
            </a>
          </div>
        </div>
      ) : (
        <form method="post" onSubmit={submit} noValidate className="grid gap-4">
          {create.error && Object.keys(remote).length === 0 && (
            <Notice tone="danger">{create.error.message}</Notice>
          )}
          <Field
            name="title"
            label="What is it for?"
            placeholder="Pottery class, 12 January"
            maxLength={100}
            error={fields.title}
          />
          <Field
            name="amount"
            label={`Amount in ${merchant.defaultCurrency}`}
            inputMode="decimal"
            placeholder="750.00"
            error={fields.amount}
          />
          <Field
            name="description"
            label="More details (optional)"
            maxLength={255}
            error={fields.description}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              name="maxPayments"
              label="Most payments (optional)"
              inputMode="numeric"
              placeholder="No limit"
              error={fields.maxPayments}
            />
            <Field
              name="endDate"
              type="date"
              label="Last day (optional)"
              error={fields.endDate ?? fields.expiresAt}
            />
          </div>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Creating link…' : 'Create link'}
          </Button>
        </form>
      )}
    </Dialog>
  );
}
