'use client';

import type { CheckoutView } from '@forgepay/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, LoaderCircle, TimerOff } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { Button, buttonClass, cn, Notice, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { readableOn } from '@/lib/brand';
import { formatMoney, METHOD_NAMES } from '@/lib/format';
import { returnLink, useCheckout, useCheckoutToken } from './use-checkout';

type Method = keyof typeof METHOD_NAMES;

export function Checkout() {
  const token = useCheckoutToken();
  const { data, error, refetch } = useCheckout(token);

  if (token === '' || (error && 'code' in error && error.code === 'NOT_FOUND')) {
    return (
      <Message icon={<TimerOff aria-hidden="true" />} title="This checkout link does not work">
        Part of the address may be missing. Go back to the shop and start the payment again.
      </Message>
    );
  }
  if (error && !data) {
    return (
      <Message icon={<TimerOff aria-hidden="true" />} title="The checkout could not be loaded">
        {error.message}
        <Button variant="secondary" className="mt-4 flex" onClick={() => void refetch()}>
          Try again
        </Button>
      </Message>
    );
  }
  if (!data || !token) {
    return (
      <div role="status" aria-label="Loading checkout" className="mx-auto max-w-4xl p-6 pt-24">
        <Skeleton className="h-96" />
      </div>
    );
  }
  return <CheckoutPageBody checkout={data} token={token} />;
}

function Message({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto grid max-w-md gap-3 px-6 py-24">
      <span className="text-muted [&_svg]:size-8">{icon}</span>
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      <div className="text-muted">{children}</div>
    </main>
  );
}

function CheckoutPageBody({ checkout, token }: { checkout: CheckoutView; token: string }) {
  const { order, merchantName, customer, payment, status } = checkout;
  const color = checkout.brandColor ?? '#4f46e5';
  const brand = { '--brand': color, '--on-brand': readableOn(color) } as CSSProperties;
  const amount = formatMoney(order.amount, order.currency);
  const cancelHref = returnLink(checkout.cancelUrl, order.id);

  return (
    <div style={brand} className="flex min-h-dvh flex-col">
      <p className="bg-warning-tint px-4 py-2 text-center text-sm">
        <strong className="font-semibold">Test payment.</strong> No real money will move. Never
        enter real card details.
      </p>
      <div className="mx-auto grid w-full max-w-4xl flex-1 content-start gap-8 px-5 py-8 md:grid-cols-[1fr_1.15fr] md:gap-14 md:py-16">
        <section aria-label="Order" className="grid content-start gap-5">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="grid size-10 place-items-center bg-(--brand) text-lg font-bold text-(--on-brand)"
              style={{ clipPath: 'polygon(14% 0, 100% 0, 100% 78%, 80% 100%, 0 100%, 0 22%)' }}
            >
              {merchantName.trim().charAt(0).toUpperCase()}
            </span>
            <span className="font-semibold">{merchantName}</span>
          </div>
          <div className="grid gap-1">
            <p className="text-muted">{order.description ?? 'Your order'}</p>
            <p className="text-4xl font-bold tracking-tight">{amount}</p>
          </div>
          {customer && (
            <div className="text-sm">
              <p className="text-muted">Paying as</p>
              {customer.name && <p className="font-medium">{customer.name}</p>}
              <p className="break-all">{customer.email}</p>
            </div>
          )}
          <p className="text-sm break-all text-muted">Order {order.id}</p>
          {cancelHref && status === 'OPEN' && payment?.status !== 'PENDING' && (
            <a href={cancelHref} className="justify-self-start text-sm font-medium underline">
              Cancel and return to {merchantName}
            </a>
          )}
        </section>

        <main className="grid content-start gap-5 rounded-lg border border-line bg-surface p-5 sm:p-7">
          {status === 'COMPLETED' ? (
            <Paid checkout={checkout} token={token} />
          ) : payment?.status === 'PENDING' ? (
            <Waiting token={token} />
          ) : status === 'EXPIRED' ? (
            <div className="grid gap-2">
              <h1 className="text-xl font-bold tracking-tight">This checkout has expired</h1>
              <p className="text-muted">
                You were not charged. Go back to {merchantName} to start again.
              </p>
            </div>
          ) : (
            <PayForm checkout={checkout} token={token} amount={amount} />
          )}
        </main>
      </div>
      <footer className="flex items-center justify-center gap-2 px-5 pb-8 text-sm text-muted">
        Payment page by <Logo />
      </footer>
    </div>
  );
}

const brandButton = 'bg-(--brand) text-(--on-brand) hover:bg-(--brand) hover:opacity-90';

function PayForm({
  checkout,
  token,
  amount,
}: {
  checkout: CheckoutView;
  token: string;
  amount: string;
}) {
  const queryClient = useQueryClient();
  const [method, setMethod] = useState<Method>('UPI');
  const [choice, setChoice] = useState<string | null>(null);
  const options = checkout.instruments.filter((instrument) => instrument.method === method);
  const selected = options.find((option) => option.id === choice) ?? options[0];

  const pay = useMutation({
    mutationFn: (instrument: string) =>
      api<CheckoutView>('/pay', { method: 'POST', checkoutToken: token, body: { instrument } }),
    onSuccess: (view) => queryClient.setQueryData(['checkout', token], view),
    // For example, already paid in another tab: show what is true now.
    onError: () => queryClient.invalidateQueries({ queryKey: ['checkout', token] }),
  });
  const failure = checkout.payment?.status === 'FAILED' ? checkout.payment.failure : null;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (selected) pay.mutate(selected.id);
      }}
      className="grid gap-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-xl font-bold tracking-tight">Choose how to pay</h1>
        <TimeLeft until={checkout.expiresAt} token={token} />
      </div>
      {!pay.isPending && pay.error && <Notice tone="danger">{pay.error.message}</Notice>}
      {!pay.isPending && !pay.error && failure && (
        <Notice tone="danger">
          {failure.message} You were not charged. Choose another way to pay.
        </Notice>
      )}

      <div role="group" aria-label="Payment method" className="grid grid-cols-3 gap-1.5">
        {(Object.keys(METHOD_NAMES) as Method[]).map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={method === name}
            disabled={pay.isPending}
            onClick={() => setMethod(name)}
            className={cn(
              'min-h-11 rounded-md border border-line px-1 text-sm font-semibold hover:border-muted',
              method === name && 'border-ink bg-ink text-page hover:border-ink',
            )}
          >
            {METHOD_NAMES[name]}
          </button>
        ))}
      </div>

      <fieldset
        disabled={pay.isPending}
        className="grid gap-px overflow-hidden rounded-md border border-line bg-line"
      >
        <legend className="sr-only">Test {METHOD_NAMES[method]} options</legend>
        {options.map((option) => (
          <label
            key={option.id}
            className="flex cursor-pointer items-start gap-3 bg-surface px-4 py-3 has-checked:bg-page"
          >
            <input
              type="radio"
              name="instrument"
              value={option.id}
              checked={selected?.id === option.id}
              onChange={() => setChoice(option.id)}
              className="mt-1 size-4 shrink-0 accent-(--brand)"
            />
            <span>
              <span className="block font-medium">{option.label}</span>
              <span className="block text-sm text-muted">{option.description}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <Button
        type="submit"
        disabled={pay.isPending}
        className={cn('min-h-12 text-base', brandButton)}
      >
        {pay.isPending ? (
          <>
            <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
            Processing…
          </>
        ) : (
          `Pay ${amount}`
        )}
      </Button>
    </form>
  );
}

function TimeLeft({ until, token }: { until: string; token: string }) {
  const queryClient = useQueryClient();
  const [now, setNow] = useState(() => Date.now());
  const seconds = Math.max(0, Math.floor((Date.parse(until) - now) / 1000));
  const over = seconds === 0;
  useEffect(() => {
    if (over) {
      void queryClient.invalidateQueries({ queryKey: ['checkout', token] });
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [over, queryClient, token]);
  const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return <p className="text-sm text-muted tabular-nums">{text} left</p>;
}

function Waiting({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => api<CheckoutView>('/cancel', { method: 'POST', checkoutToken: token }),
    onSuccess: (view) => queryClient.setQueryData(['checkout', token], view),
  });
  return (
    <div role="status" className="grid gap-4">
      <Clock aria-hidden="true" className="size-8 text-warning" />
      <div className="grid gap-2">
        <h1 className="text-xl font-bold tracking-tight">Waiting for confirmation</h1>
        <p className="text-muted">
          The payment provider has not confirmed yet. This page updates by itself, so you can leave
          it open.
        </p>
      </div>
      {cancel.error && <Notice tone="danger">{cancel.error.message}</Notice>}
      <Button
        variant="secondary"
        className="justify-self-start"
        disabled={cancel.isPending}
        onClick={() => cancel.mutate()}
      >
        {cancel.isPending ? 'Cancelling…' : 'Cancel and pay another way'}
      </Button>
    </div>
  );
}

function Paid({ checkout, token }: { checkout: CheckoutView; token: string }) {
  const { order, merchantName } = checkout;
  const back = returnLink(checkout.successUrl, order.id);
  return (
    <div role="status" className="grid gap-5">
      <span className="grid size-12 place-items-center rounded-full bg-success/15 text-success">
        <Check aria-hidden="true" className="size-6" strokeWidth={3} />
      </span>
      <div className="grid gap-2">
        <h1 className="text-xl font-bold tracking-tight">Payment successful</h1>
        <p className="text-muted">
          You paid {merchantName} {formatMoney(order.amount, order.currency)} in this test.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {back && (
          <a href={back} className={cn(buttonClass(), brandButton)}>
            Return to {merchantName}
          </a>
        )}
        <Link href={`/checkout/receipt#${token}`} className={buttonClass({ variant: 'secondary' })}>
          View receipt
        </Link>
      </div>
    </div>
  );
}
