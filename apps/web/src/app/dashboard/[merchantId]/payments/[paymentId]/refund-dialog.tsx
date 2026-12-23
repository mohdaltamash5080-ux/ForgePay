'use client';

import type { RefundBody, TransactionDetail } from '@forgepay/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Dialog } from '@/components/dialog';
import { Button, Field, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { formatMoney, parseAmount } from '@/lib/format';
import { useMerchant } from '@/lib/session';

type Props = {
  payment: TransactionDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function RefundDialog(props: Props) {
  const { payment, open, onOpenChange } = props;
  // The page refreshes while a refund is being sent, and by then the refund is
  // already subtracted. Until it is finished, keep showing the limit it was sent with.
  const [sentLimit, setSentLimit] = useState<number | null>(null);
  const limit = sentLimit ?? payment.refundableAmount;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Refund this payment"
      description={`Up to ${formatMoney(limit, payment.currency)} can go back to the customer. A refund cannot be undone.`}
    >
      {/* Mounted only while open, so each refund starts with a fresh form and key. */}
      <RefundForm {...props} limit={limit} onSending={setSentLimit} />
    </Dialog>
  );
}

type FormProps = Props & {
  limit: number;
  onSending: (limit: number | null) => void;
};

function RefundForm({ payment, onOpenChange, limit, onSending }: FormProps) {
  const { me, apiBase } = useMerchant();
  const queryClient = useQueryClient();
  const { currency } = payment;
  const [text, setText] = useState((limit / 100).toFixed(2));
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const amount = parseAmount(text);

  const problem =
    amount === null || amount === 0
      ? 'Enter an amount such as 499 or 499.50'
      : amount > limit
        ? `At most ${formatMoney(limit, currency)} can be refunded`
        : undefined;

  const refund = useMutation({
    mutationFn: (body: object) =>
      api<RefundBody>(`${apiBase}/payments/${payment.id}/refunds`, {
        method: 'POST',
        csrfToken: me.csrfToken,
        // The same key is sent again if this attempt fails, so a retry after a
        // lost connection can never refund twice.
        idempotencyKey,
        body,
      }),
    onMutate: () => onSending(limit),
    onSettled: () => onSending(null),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['area', apiBase] });
      if (result.status === 'FAILED') {
        toast.error('The provider rejected the refund. No money was returned.');
      } else {
        toast.success(`${formatMoney(result.amount, currency)} refunded`);
      }
      onOpenChange(false);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (problem) return;
    const reason = String(new FormData(event.currentTarget).get('reason')).trim();
    refund.mutate({ amount, ...(reason && { reason }) });
  }

  /** A changed form is a different refund, so it needs its own key. */
  const edited = () => {
    if (refund.isError) {
      refund.reset();
      setIdempotencyKey(crypto.randomUUID());
    }
  };

  return (
    <form method="post" onSubmit={submit} onChange={edited} noValidate className="grid gap-4">
      {refund.error && <Notice tone="danger">{refund.error.message}</Notice>}
      <Field
        name="refundAmount"
        label={`Amount in ${currency}`}
        inputMode="decimal"
        value={text}
        onChange={(event) => setText(event.target.value)}
        error={problem}
      />
      <Field name="reason" label="Reason (optional)" maxLength={255} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          Keep payment
        </Button>
        <Button type="submit" variant="danger" disabled={Boolean(problem) || refund.isPending}>
          {refund.isPending
            ? 'Refunding…'
            : problem
              ? 'Refund'
              : `Refund ${formatMoney(amount!, currency)}`}
        </Button>
      </div>
    </form>
  );
}
