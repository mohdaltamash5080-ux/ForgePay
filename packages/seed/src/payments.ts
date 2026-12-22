import { newId, type Database, type TenantScope } from '@forgepay/db';
import { createOrder, createRefund, payOrder, resolvePayment, type Engine } from '@forgepay/engine';
import { createProviders } from '@forgepay/providers';

const DAY = 86_400_000;
const PEOPLE = ['Aarav', 'Diya', 'Kabir', 'Ishita', 'Rohan', 'Sara', 'Vikram', 'Zoya'];

// How often each way to pay is used, out of 100.
const MIX: [string, number][] = [
  ['upi_success', 46],
  ['card_success', 24],
  ['netbanking_success', 10],
  ['card_declined', 7],
  ['card_insufficient_funds', 4],
  ['netbanking_failed', 2],
  ['upi_pending', 3],
  ['upi_timeout', 4],
];

/** Repeatable "random" numbers, so everyone gets similar demo data. */
function numbers(seed: number) {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

type Plan = { count: number; seed: number; products: [string, number][] };

/**
 * Creates past payments by running the real payment engine with its clock set
 * back, so ledger entries, history and events are genuine. Runs once per merchant.
 */
export async function seedPayments(db: Database, merchantId: string, plan: Plan): Promise<number> {
  if (await db.order.findFirst({ where: { merchantId } })) return 0;

  const scope: TenantScope = { merchantId, mode: 'TEST' };
  const random = numbers(plan.seed);
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)]!;
  const pickInstrument = () => {
    let point = random() * 100;
    return MIX.find(([, share]) => (point -= share) < 0)?.[0] ?? 'upi_success';
  };

  const today = Date.now();
  const times = Array.from({ length: plan.count }, () => today - DAY / 12 - random() * 30 * DAY);
  let now = 0;
  const clock = () => new Date(now);
  const engine: Engine = { db, clock, providers: createProviders(db, { clock, timeoutMs: 0 }) };

  for (const time of times.sort((a, b) => a - b)) {
    now = time;
    const [description, price] = pick(plan.products);
    const name = pick(PEOPLE);
    const order = await createOrder(engine, scope, newId('order'), {
      amount: price * (1 + Math.floor(random() * 3)),
      currency: 'INR',
      description,
      customer: { name, email: `${name.toLowerCase()}@example.test` },
      metadata: {},
    });
    now += 60_000;
    let payment = await payOrder(engine, scope, order.id, pickInstrument());
    if (payment.status === 'PENDING') {
      now += payment.instrument === 'upi_pending' ? 25_000 : 16 * 60_000;
      payment = await resolvePayment(engine, scope, payment.id);
    }
    const chance = random();
    if (payment.status === 'CAPTURED' && chance < 0.12) {
      now += 45 * 60_000;
      const part = Math.floor(Number(payment.amount) / 200) * 100;
      await createRefund(engine, scope, newId('refund'), {
        paymentId: payment.id,
        reason: 'Customer request',
        ...(chance < 0.06 && { amount: part }),
      });
    }
  }
  return plan.count;
}
