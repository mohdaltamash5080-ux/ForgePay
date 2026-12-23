'use client';

import type { PublicPaymentLink } from '@forgepay/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { CSSProperties, FormEvent } from 'react';
import { Logo } from '@/components/logo';
import { MerchantMark, brandButton } from '@/components/merchant-mark';
import { Button, ErrorState, Field, Notice, Skeleton } from '@/components/ui';
import { RequestError, visitorApi } from '@/lib/api';
import { readableOn } from '@/lib/brand';
import { formatMoney } from '@/lib/format';

const CLOSED: Record<string, string> = {
  DISABLED: 'The business has switched this link off.',
  EXPIRED: 'The last day to pay has passed.',
  COMPLETED: 'It has taken all the payments it can.',
};

export function PayLink({ slug }: { slug: string }) {
  const path = `/links/${encodeURIComponent(slug)}`;
  const link = useQuery({
    queryKey: ['payment-link', slug],
    queryFn: () => visitorApi<PublicPaymentLink>(path),
  });
  const start = useMutation({
    mutationFn: (body: object) => visitorApi<{ token: string }>(`${path}/start`, body),
    onSuccess: ({ token }) => window.location.assign(`/checkout#${token}`),
    onError: () => link.refetch(),
  });

  if (!link.data) {
    if (link.error instanceof RequestError && link.error.code === 'NOT_FOUND') {
      return (
        <main className="mx-auto grid max-w-md gap-3 px-6 py-24">
          <h1 className="text-2xl font-bold tracking-tight">This payment link does not exist</h1>
          <p className="text-muted">Check the address, or ask the person who sent it.</p>
        </main>
      );
    }
    return (
      <main className="mx-auto max-w-md px-5 py-16">
        {link.error ? (
          <ErrorState message={link.error.message} onRetry={() => void link.refetch()} />
        ) : (
          <div role="status" aria-label="Loading payment link">
            <Skeleton className="h-96" />
          </div>
        )}
      </main>
    );
  }

  const { merchantName, brandColor, title, description, amount, currency, status } = link.data;
  const color = brandColor ?? '#4f46e5';
  const brand = { '--brand': color, '--on-brand': readableOn(color) } as CSSProperties;
  const fields = start.error instanceof RequestError ? start.error.fields : {};
  // Stays busy after success, while the browser opens the checkout.
  const busy = start.isPending || start.isSuccess;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    start.mutate({ name: String(form.get('name')), email: String(form.get('email')) });
  }

  return (
    <div style={brand} className="flex min-h-dvh flex-col">
      <p className="bg-warning-tint px-4 py-2 text-center text-sm">
        <strong className="font-semibold">Test payment.</strong> No real money will move. Never
        enter real card or personal details.
      </p>
      <main className="mx-auto grid w-full max-w-md flex-1 content-start gap-7 px-5 py-10 sm:py-16">
        <MerchantMark name={merchantName} />
        <div className="grid gap-1.5">
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="text-4xl font-bold tracking-tight">{formatMoney(amount, currency)}</p>
          {description && <p className="mt-1 text-muted">{description}</p>}
        </div>
        {status === 'ACTIVE' ? (
          <form
            method="post"
            onSubmit={submit}
            noValidate
            className="grid gap-4 rounded-lg border border-line bg-surface p-5 sm:p-6"
          >
            {start.error && Object.keys(fields).length === 0 && (
              <Notice tone="danger">{start.error.message}</Notice>
            )}
            <Field name="name" label="Your name" autoComplete="name" error={fields.name} />
            <Field
              name="email"
              type="email"
              label="Email"
              autoComplete="email"
              error={fields.email}
            />
            <Button type="submit" disabled={busy} className={brandButton}>
              {busy ? 'Opening checkout…' : 'Continue to payment'}
            </Button>
          </form>
        ) : (
          <div className="grid gap-1 rounded-lg border border-line bg-surface p-5 sm:p-6">
            <h2 className="font-semibold">This link is closed</h2>
            <p className="text-muted">
              {CLOSED[status]} Ask {merchantName} if you still need to pay.
            </p>
          </div>
        )}
      </main>
      <footer className="flex items-center justify-center gap-2 px-5 pb-8 text-sm text-muted">
        Payment page by <Logo />
      </footer>
    </div>
  );
}
