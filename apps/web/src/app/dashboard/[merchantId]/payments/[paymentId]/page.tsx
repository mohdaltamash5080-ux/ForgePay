'use client';

import type { TransactionDetail } from '@forgepay/contracts';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { DISPUTE_REASONS_TEXT, DisputeBadge } from '@/components/dispute';
import { PaymentTrack, StatusBadge } from '@/components/status';
import { Button, ErrorState, Skeleton } from '@/components/ui';
import { formatDateTime, formatMoney, formatTime, METHOD_NAMES } from '@/lib/format';
import { useData, useMerchant } from '@/lib/session';
import { tableClass } from '@/components/table';
import { RefundDialog } from './refund-dialog';

const ACCOUNTS: Record<string, string> = {
  PROVIDER_CLEARING: 'Held by the provider',
  MERCHANT_BALANCE: 'Owed to you',
};

const LEDGER_KINDS: Record<string, string> = {
  CAPTURE: 'Payment',
  REFUND: 'Refund',
  REVERSAL: 'Lost dispute',
};
const DISPUTE_TEXT = {
  OPEN: 'The customer has asked their bank for this money back. It is held until the bank decides, and cannot be refunded.',
  WON: 'The bank decided for you, so you keep the money.',
  LOST: 'The bank decided for the customer, so the money left your balance.',
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 py-2.5 sm:grid-cols-[9rem_1fr] sm:gap-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="min-w-0 text-sm font-medium break-words">{children}</dd>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-lg border border-line bg-surface">
      <h2 className="px-5 py-4 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default function TransactionPage() {
  const { paymentId } = useParams<{ paymentId: string }>();
  const { home, merchant } = useMerchant();
  const [refunding, setRefunding] = useState(false);
  const { data, error, refetch } = useData<TransactionDetail>(`/payments/${paymentId}`);

  const back = (
    <Link
      href={`${home}/payments`}
      className="inline-flex items-center gap-2 justify-self-start text-sm font-medium text-muted hover:text-ink"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      Transactions
    </Link>
  );
  if (!data) {
    return (
      <>
        {back}
        {error ? (
          <ErrorState message={error.message} onRetry={() => void refetch()} />
        ) : (
          <div role="status" aria-label="Loading the payment">
            <Skeleton className="h-80" />
          </div>
        )}
      </>
    );
  }

  const money = (amount: number) => formatMoney(amount, data.currency);
  return (
    <>
      {back}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-2">
          <h1 className="text-4xl font-bold tracking-tight">{money(data.amount)}</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <StatusBadge status={data.status} />
            <span className="text-sm text-muted">{formatDateTime(data.createdAt)}</span>
          </div>
        </div>
        {data.refundableAmount > 0 && merchant.status === 'ACTIVE' && (
          <Button variant="secondary" onClick={() => setRefunding(true)}>
            <RotateCcw aria-hidden="true" className="size-4" />
            Refund
          </Button>
        )}
      </div>
      <RefundDialog payment={data} open={refunding} onOpenChange={setRefunding} />

      <section aria-label="What happened">
        <PaymentTrack
          steps={data.history.map(({ to, at }) => ({ status: to, note: formatTime(at) }))}
        />
        {data.failure && <p className="mt-3 text-sm text-danger">{data.failure.message}</p>}
      </section>

      {data.dispute && (
        <section
          aria-label="Dispute"
          className="grid gap-1 rounded-lg border border-line bg-surface px-5 py-4"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <h2 className="font-semibold">Dispute over {money(data.dispute.amount)}</h2>
            <DisputeBadge status={data.dispute.status} />
          </div>
          <p className="max-w-prose text-sm">
            {DISPUTE_REASONS_TEXT[data.dispute.reason]}. {DISPUTE_TEXT[data.dispute.status]}
          </p>
        </section>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel title="Details">
          <dl className="divide-y divide-line border-t border-line px-5 pb-2">
            <Row label="Customer">
              {data.customer ? (
                <>
                  {data.customer.name && <span className="block">{data.customer.name}</span>}
                  <span className="block font-normal text-muted">{data.customer.email}</span>
                </>
              ) : (
                'Not given'
              )}
            </Row>
            <Row label="For">{data.description ?? 'No description'}</Row>
            <Row label="Paid with">
              {METHOD_NAMES[data.method]}, {data.instrument}
            </Row>
            <Row label="Refunded">{money(data.refundedAmount)}</Row>
            <Row label="Payment ID">{data.id}</Row>
            <Row label="Order ID">{data.orderId}</Row>
            {data.order.receipt && <Row label="Your reference">{data.order.receipt}</Row>}
            {data.providerReference && (
              <Row label="Provider reference">{data.providerReference}</Row>
            )}
          </dl>
        </Panel>

        <div className="grid gap-6">
          <Panel title="Ledger">
            {data.ledger.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-muted">
                Nothing was recorded, because no money moved.
              </p>
            ) : (
              <table className="w-full text-sm tabular-nums">
                <thead className={tableClass.head}>
                  <tr>
                    <th>Account</th>
                    <th className="text-right">Debit</th>
                    <th className="text-right">Credit</th>
                  </tr>
                </thead>
                {data.ledger.map((transaction) => (
                  <tbody key={transaction.id} className={tableClass.body}>
                    <tr className="bg-line/30">
                      <th colSpan={3} scope="colgroup" className="px-5 py-2 text-left font-medium">
                        {LEDGER_KINDS[transaction.kind] ?? transaction.kind},{' '}
                        {formatDateTime(transaction.at)}
                      </th>
                    </tr>
                    {transaction.entries.map(({ account, direction, amount }) => (
                      <tr key={account}>
                        <td>{ACCOUNTS[account] ?? account}</td>
                        <td className="text-right">{direction === 'DEBIT' && money(amount)}</td>
                        <td className="text-right">{direction === 'CREDIT' && money(amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            )}
          </Panel>
          {data.refunds.length > 0 && (
            <Panel title="Refunds">
              <ul className="divide-y divide-line border-t border-line text-sm">
                {data.refunds.map((refund) => (
                  <li key={refund.id} className="flex justify-between gap-4 px-5 py-3">
                    <div className="grid gap-0.5">
                      <StatusBadge status={refund.status} />
                      <span className="text-muted">{refund.reason ?? 'No reason given'}</span>
                    </div>
                    <div className="grid justify-items-end gap-0.5">
                      <span className="font-medium tabular-nums">{money(refund.amount)}</span>
                      <span className="text-muted">{formatDateTime(refund.createdAt)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
