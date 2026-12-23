'use client';

import type { AdminMerchantDetail } from '@forgepay/contracts';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Dialog } from '@/components/dialog';
import { StatusBadge } from '@/components/status';
import { Button, ErrorState, Field, Notice, Skeleton } from '@/components/ui';
import { RequestError } from '@/lib/api';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useData } from '@/lib/session';
import { useChange } from '@/lib/use-change';

export default function MerchantPage() {
  const { merchantId } = useParams<{ merchantId: string }>();
  const { data, error, refetch } = useData<AdminMerchantDetail>(`/merchants/${merchantId}`);
  return (
    <>
      <Link
        href="/admin/merchants"
        className="inline-flex items-center gap-2 justify-self-start text-sm font-medium text-muted hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Merchants
      </Link>
      {!data && error && <ErrorState message={error.message} onRetry={() => void refetch()} />}
      {!data && !error && (
        <div role="status" aria-label="Loading the business">
          <Skeleton className="h-60" />
        </div>
      )}
      {data && <Merchant merchant={data} />}
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 py-2.5 sm:grid-cols-[11rem_1fr] sm:gap-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="min-w-0 text-sm font-medium break-words">{children}</dd>
    </div>
  );
}

function Merchant({ merchant }: { merchant: AdminMerchantDetail }) {
  const { id, name, status, suspendedAt, suspensionReason, volume, balances } = merchant;
  const [dialog, setDialog] = useState<'suspend' | 'reactivate' | null>(null);
  const reactivate = useChange<AdminMerchantDetail>(
    () => ({ path: `/merchants/${id}/reactivate` }),
    () => {
      setDialog(null);
      toast.success(`${name} can take payments again`);
    },
  );
  const money = (rows: { currency: string; amount: number }[]) =>
    rows.length === 0
      ? 'None'
      : rows.map(({ currency, amount }) => formatMoney(amount, currency)).join(', ');

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-2">
          <h1 className="text-2xl font-bold tracking-tight">{name}</h1>
          <StatusBadge status={status} />
        </div>
        {status === 'ACTIVE' ? (
          <Button variant="danger" onClick={() => setDialog('suspend')}>
            Suspend
          </Button>
        ) : (
          <Button onClick={() => setDialog('reactivate')}>Reactivate</Button>
        )}
      </div>
      {suspendedAt && (
        <p className="max-w-prose">
          Suspended {formatDateTime(suspendedAt)}. Reason: {suspensionReason}
        </p>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-line bg-surface px-5 py-4">
          <h2 className="font-semibold">Business</h2>
          <dl className="mt-2 divide-y divide-line">
            <Row label="Taken in 30 days">{money(volume)}</Row>
            <Row label="Successful payments">{merchant.payments} in 30 days</Row>
            <Row label="Owed to them">{money(balances)}</Row>
            <Row label="Open disputes">{merchant.openDisputes}</Row>
            <Row label="Open risk flags">{merchant.openRiskFlags}</Row>
            <Row label="API keys">{merchant.apiKeys}</Row>
            <Row label="Webhooks">{merchant.webhooks}</Row>
            <Row label="Joined">{formatDateTime(merchant.createdAt)}</Row>
            <Row label="ID">{id}</Row>
          </dl>
          <Link
            href={`/admin/audit?q=${id}`}
            className="mt-3 inline-block text-sm font-medium text-accent underline underline-offset-4"
          >
            See what happened here
          </Link>
        </section>
        <section className="rounded-lg border border-line bg-surface">
          <h2 className="px-5 py-4 font-semibold">People</h2>
          <ul className="divide-y divide-line border-t border-line text-sm">
            {merchant.members.map((person) => (
              <li key={person.id} className="flex justify-between gap-4 px-5 py-3">
                <span className="min-w-0">
                  <span className="block font-medium">{person.name}</span>
                  <span className="block break-all text-muted">{person.email}</span>
                </span>
                <span>{person.role === 'OWNER' ? 'Owner' : 'Member'}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <SuspendDialog
        merchant={merchant}
        open={dialog === 'suspend'}
        onClose={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === 'reactivate'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={`Reactivate ${name}?`}
        description="Payments, API keys and payment links work again at once."
        action="Reactivate"
        safe
        pending={reactivate.isPending}
        error={reactivate.error}
        onConfirm={() => reactivate.mutate()}
      />
    </>
  );
}

type SuspendProps = { merchant: AdminMerchantDetail; open: boolean; onClose: () => void };

function SuspendDialog({ merchant: { id, name }, open, onClose }: SuspendProps) {
  const suspend = useChange<AdminMerchantDetail, object>(
    (body) => ({ path: `/merchants/${id}/suspend`, body }),
    () => {
      onClose();
      toast.success(`${name} is suspended`);
    },
  );
  const fields = suspend.error instanceof RequestError ? suspend.error.fields : {};
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    suspend.mutate({ reason: String(new FormData(event.currentTarget).get('reason')) });
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        suspend.reset();
        onClose();
      }}
      title={`Suspend ${name}?`}
      description="It cannot take payments or change anything until you reactivate it. Its API keys and payment links stop. Nothing is deleted."
    >
      <form method="post" onSubmit={submit} noValidate className="grid gap-4">
        {suspend.error && !fields.reason && <Notice tone="danger">{suspend.error.message}</Notice>}
        <Field
          name="reason"
          label="Reason"
          hint="The business sees this."
          maxLength={300}
          error={fields.reason}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" disabled={suspend.isPending}>
            Suspend business
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
