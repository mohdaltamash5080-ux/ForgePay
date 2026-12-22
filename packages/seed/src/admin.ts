import { newId, type Database, type TenantScope } from '@forgepay/db';
import {
  createOrder,
  openDispute,
  payOrder,
  resolveDispute,
  scanForRisk,
  type Engine,
} from '@forgepay/engine';
import { createProviders } from '@forgepay/providers';

const MINUTE = 60_000;
const DAY = 86_400_000;

/**
 * Gives administrators something to look at: one unusually large order, one
 * customer whose card fails again and again, and two disputes. Everything runs
 * through the real engine, and the real risk rules raise the flags. Runs once.
 */
export async function seedAdminExamples(db: Database, merchantId: string) {
  if (await db.dispute.findFirst({ where: { merchantId } })) return;
  const scope: TenantScope = { merchantId, mode: 'TEST' };
  const start = Date.now() - 2 * DAY;
  let now = start;
  const clock = () => new Date(now);
  const engine: Engine = { db, clock, providers: createProviders(db, { clock, timeoutMs: 0 }) };

  async function buy(name: string, description: string, amount: number, instrument: string) {
    now += 4 * MINUTE;
    const order = await createOrder(engine, scope, newId('order'), {
      amount,
      currency: 'INR',
      description,
      customer: { name, email: `${name.toLowerCase()}@example.test` },
      metadata: {},
    });
    return payOrder(engine, scope, order.id, instrument);
  }

  const parcel = await buy('Meera', 'Clay cups, set of six', 44_900, 'card_success');
  const tea = await buy('Arjun', 'Assam breakfast tea, 500 g', 105_800, 'upi_success');
  await buy('Nikhil', 'Brass kettles for a hotel, 24', 4_557_600, 'card_success');
  for (let attempt = 0; attempt < 6; attempt++) {
    await buy('Unknown', 'Masala chai, 250 g', 34_900, 'card_declined');
  }
  await scanForRisk(engine, new Date(start - DAY));

  now += 60 * MINUTE;
  const lost = await openDispute(engine, scope, parcel.id, { reason: 'NOT_RECEIVED' });
  now += 60 * MINUTE;
  await resolveDispute(engine, lost.id, 'LOST');
  await openDispute(engine, scope, tea.id, { reason: 'NOT_AS_DESCRIBED', amount: 52_900 });
}
