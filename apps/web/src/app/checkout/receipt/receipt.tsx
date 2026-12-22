'use client';

import { Download } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, Skeleton } from '@/components/ui';
import { formatDateTime, formatMoney, METHOD_NAMES } from '@/lib/format';
import { useCheckout, useCheckoutToken } from '../use-checkout';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-6 py-2.5">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium break-words">{children}</dd>
    </div>
  );
}

export function Receipt() {
  const token = useCheckoutToken();
  const { data, error } = useCheckout(token);
  const payment = data?.payment;

  if (token === '' || error || (data && !payment?.paidAt)) {
    return (
      <main className="mx-auto max-w-md px-6 py-24">
        <h1 className="text-2xl font-bold tracking-tight">There is no receipt here</h1>
        <p className="mt-2 text-muted">
          {error?.message ?? 'A receipt is available after a successful payment.'}
        </p>
      </main>
    );
  }
  if (!data || !payment?.paidAt) {
    return (
      <div role="status" aria-label="Loading receipt" className="mx-auto max-w-lg p-6 pt-16">
        <Skeleton className="h-96" />
      </div>
    );
  }

  const { order, customer } = data;
  const money = (amount: number) => formatMoney(amount, order.currency);
  return (
    <main className="mx-auto grid max-w-lg gap-6 px-5 py-10 print:max-w-none print:p-0">
      <article className="rounded-lg border border-line bg-surface p-6 text-sm print:border-0 print:p-0">
        <h1 className="text-xl font-bold tracking-tight">Receipt from {data.merchantName}</h1>
        <p className="mt-1 text-muted">Paid on {formatDateTime(payment.paidAt)}</p>
        <p className="mt-6 text-4xl font-bold tracking-tight tabular-nums">{money(order.amount)}</p>
        <dl className="mt-6 divide-y divide-line border-y border-line">
          <Row label="For">{order.description ?? 'Your order'}</Row>
          {customer && (
            <Row label="Paid by">
              {customer.name && <span className="block">{customer.name}</span>}
              {customer.email}
            </Row>
          )}
          <Row label="Paid with">{METHOD_NAMES[payment.method]}</Row>
          {payment.refundedAmount > 0 && (
            <Row label="Refunded so far">{money(payment.refundedAmount)}</Row>
          )}
          <Row label="Payment ID">{payment.id}</Row>
          <Row label="Order ID">{order.id}</Row>
        </dl>
        <p className="mt-6 font-medium">
          Test receipt. This was a simulated payment, so no money changed hands.
        </p>
      </article>
      <Button
        variant="secondary"
        className="justify-self-start print:hidden"
        onClick={() => window.print()}
      >
        <Download aria-hidden="true" className="size-4" />
        Print or save as PDF
      </Button>
    </main>
  );
}
