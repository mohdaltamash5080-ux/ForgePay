'use client';

import { useMutation } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Dialog } from '@/components/dialog';
import { Button, buttonClass, Field, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { parseAmount } from '@/lib/format';
import { useMerchant } from '@/lib/session';

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

/** Creates a real sandbox order and gives a link to its checkout. */
export function NewTestPayment({ open, onOpenChange }: Props) {
  const { me, merchant, apiBase } = useMerchant();
  const [amountError, setAmountError] = useState<string>();
  const create = useMutation({
    mutationFn: (body: object) =>
      api<{ url: string }>(`${apiBase}/test-checkouts`, {
        method: 'POST',
        csrfToken: me.csrfToken,
        body,
      }),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = parseAmount(String(form.get('amount')));
    const description = String(form.get('description')).trim();
    if (amount === null) return setAmountError('Enter an amount such as 499 or 499.50');
    setAmountError(undefined);
    create.mutate({ amount, ...(description && { description }) });
  }

  function change(next: boolean) {
    onOpenChange(next);
    if (!next) {
      create.reset();
      setAmountError(undefined);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={change}
      title={create.data ? 'Checkout ready' : 'New test payment'}
      description={
        create.data
          ? 'Open it to pay as a customer. The result shows up here within seconds.'
          : 'This creates an order and opens a checkout page for it. No real money moves.'
      }
    >
      {create.data ? (
        <a
          href={create.data.url}
          target="_blank"
          rel="noreferrer"
          onClick={() => change(false)}
          className={buttonClass()}
        >
          Open checkout
          <ExternalLink aria-hidden="true" className="size-4" />
        </a>
      ) : (
        <form method="post" onSubmit={submit} noValidate className="grid gap-4">
          {create.error && <Notice tone="danger">{create.error.message}</Notice>}
          <Field
            name="amount"
            label={`Amount in ${merchant.defaultCurrency}`}
            inputMode="decimal"
            defaultValue="499.00"
            error={amountError}
          />
          <Field name="description" label="What is it for?" placeholder="Test order" />
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Creating checkout…' : 'Create checkout'}
          </Button>
        </form>
      )}
    </Dialog>
  );
}
