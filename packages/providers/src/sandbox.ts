import { newId, type Database, type SandboxCharge } from '@forgepay/db';
import {
  ProviderTimeoutError,
  type ChargeRequest,
  type ChargeResult,
  type Instrument,
  type Money,
  type PaymentProvider,
  type RefundRequest,
  type RefundResult,
} from './types.ts';

type Behaviour = { outcome: 'success' | 'pending' | 'timeout' | 'refund-fails' } | { fail: string };

/** Fictional ways to pay. Each one always behaves the same, so tests can rely on it. */
const CATALOGUE: Record<string, Omit<Instrument, 'id'> & { behaviour: Behaviour }> = {
  upi_success: {
    method: 'UPI',
    label: 'Test UPI: success@sandbox',
    description: 'Succeeds at once',
    behaviour: { outcome: 'success' },
  },
  upi_pending: {
    method: 'UPI',
    label: 'Test UPI: slow@sandbox',
    description: 'Stays pending for 20 seconds, then succeeds',
    behaviour: { outcome: 'pending' },
  },
  upi_timeout: {
    method: 'UPI',
    label: 'Test UPI: timeout@sandbox',
    description: 'The provider never answers, so the payment expires',
    behaviour: { outcome: 'timeout' },
  },
  card_success: {
    method: 'CARD',
    label: 'Test card A',
    description: 'Succeeds at once',
    behaviour: { outcome: 'success' },
  },
  card_declined: {
    method: 'CARD',
    label: 'Test card B',
    description: 'Declined by the bank',
    behaviour: { fail: 'card_declined' },
  },
  card_insufficient_funds: {
    method: 'CARD',
    label: 'Test card C',
    description: 'Not enough money in the account',
    behaviour: { fail: 'insufficient_funds' },
  },
  card_refund_fails: {
    method: 'CARD',
    label: 'Test card D',
    description: 'The payment succeeds, but every refund fails',
    behaviour: { outcome: 'refund-fails' },
  },
  netbanking_success: {
    method: 'NETBANKING',
    label: 'Sandbox Bank',
    description: 'Succeeds at once',
    behaviour: { outcome: 'success' },
  },
  netbanking_failed: {
    method: 'NETBANKING',
    label: 'Unlucky Bank',
    description: 'The bank rejects the payment',
    behaviour: { fail: 'bank_rejected' },
  },
};

export const PENDING_SECONDS = 20;

type Options = { clock?: () => Date; timeoutMs?: number };

const toResult = (charge: SandboxCharge): ChargeResult => ({
  status: charge.status.toLowerCase() as ChargeResult['status'],
  reference: charge.reference,
  amount: charge.amount,
  currency: charge.currency,
  refundedAmount: charge.refundedAmount,
  ...(charge.failureCode && { failureCode: charge.failureCode }),
});

/**
 * A stand-in for a payment company. It keeps its own records, in its own
 * tables, and never looks at ForgePay's.
 */
export function createSandboxProvider(db: Database, options: Options = {}): PaymentProvider {
  const { clock = () => new Date(), timeoutMs = 2000 } = options;

  /** Moves slow charges to "succeeded" once their waiting time is over. */
  async function read(paymentId: string): Promise<SandboxCharge | null> {
    await db.sandboxCharge.updateMany({
      where: { paymentId, status: 'PENDING', settlesAt: { lte: clock() } },
      data: { status: 'SUCCEEDED' },
    });
    return db.sandboxCharge.findUnique({ where: { paymentId } });
  }

  /** Creates the charge unless one with this ID already exists. */
  async function createOnce(data: Omit<SandboxCharge, 'reference' | 'refundedAmount'>) {
    const { count } = await db.sandboxCharge.createMany({
      data: { ...data, reference: newId('sandboxCharge') },
      skipDuplicates: true,
    });
    const charge = await read(data.paymentId);
    return { charge: charge!, created: count === 1 };
  }

  return {
    id: 'SANDBOX',
    instruments: Object.entries(CATALOGUE).map(([id, { method, label, description }]) => ({
      id,
      method,
      label,
      description,
    })),

    async charge({ paymentId, instrument, amount, currency }: ChargeRequest) {
      const behaviour = CATALOGUE[instrument]?.behaviour;
      if (!behaviour) throw new Error(`Unknown sandbox instrument: ${instrument}`);
      const now = clock();
      const waits =
        'outcome' in behaviour &&
        (behaviour.outcome === 'pending' || behaviour.outcome === 'timeout');
      const settles = 'outcome' in behaviour && behaviour.outcome === 'pending';

      const { charge } = await createOnce({
        paymentId,
        instrument,
        amount,
        currency,
        status: 'fail' in behaviour ? 'FAILED' : waits ? 'PENDING' : 'SUCCEEDED',
        failureCode: 'fail' in behaviour ? behaviour.fail : null,
        settlesAt: settles ? new Date(now.getTime() + PENDING_SECONDS * 1000) : null,
        createdAt: now,
      });
      if ('outcome' in behaviour && behaviour.outcome === 'timeout') {
        await new Promise((resolve) => setTimeout(resolve, timeoutMs));
        throw new ProviderTimeoutError('The sandbox provider did not answer in time');
      }
      return toResult(charge);
    },

    async lookup(paymentId: string) {
      const charge = await read(paymentId);
      return charge && toResult(charge);
    },

    async cancel({ paymentId, amount, currency }: Money & { paymentId: string }) {
      // If the charge never arrived, record it as cancelled now. A late charge
      // with the same ID will then find this record and be refused.
      const { charge, created } = await createOnce({
        paymentId,
        amount,
        currency,
        instrument: null,
        status: 'CANCELLED',
        failureCode: null,
        settlesAt: null,
        createdAt: clock(),
      });
      if (created || charge.status !== 'PENDING') return toResult(charge);
      await db.sandboxCharge.updateMany({
        where: { paymentId, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      return toResult((await read(paymentId))!);
    },

    async refund({ refundId, paymentId, amount }: RefundRequest): Promise<RefundResult> {
      return db.$transaction(
        async (tx) => {
          await tx.$queryRaw`
            SELECT 1 FROM sandbox_charges WHERE "paymentId" = ${paymentId} FOR UPDATE`;
          let refund = await tx.sandboxRefund.findUnique({ where: { refundId } });
          if (!refund) {
            const charge = await tx.sandboxCharge.findUniqueOrThrow({ where: { paymentId } });
            const behaviour = CATALOGUE[charge.instrument ?? '']?.behaviour;
            const failureCode =
              charge.status !== 'SUCCEEDED'
                ? 'charge_not_successful'
                : charge.refundedAmount + amount > charge.amount
                  ? 'amount_too_large'
                  : behaviour && 'outcome' in behaviour && behaviour.outcome === 'refund-fails'
                    ? 'refund_rejected'
                    : null;
            refund = await tx.sandboxRefund.create({
              data: {
                refundId,
                paymentId,
                amount,
                failureCode,
                succeeded: failureCode === null,
                reference: newId('sandboxRefund'),
                createdAt: clock(),
              },
            });
            if (refund.succeeded) {
              await tx.sandboxCharge.update({
                where: { paymentId },
                data: { refundedAmount: { increment: amount } },
              });
            }
          }
          return {
            status: refund.succeeded ? 'succeeded' : 'failed',
            reference: refund.reference,
            ...(refund.failureCode && { failureCode: refund.failureCode }),
          };
        },
        { maxWait: 10_000, timeout: 10_000 },
      );
    },
  };
}
