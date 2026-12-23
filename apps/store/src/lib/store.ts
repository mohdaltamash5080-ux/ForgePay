import { randomBytes } from 'node:crypto';
import type { ForgePay, ForgePayEvent, Payment } from '@forgepay/sdk';
import { z } from 'zod';
import { CATALOGUE, CURRENCY, MOST_OF_ONE_ITEM } from './catalogue.ts';
import type { StoreDatabase, Tx } from './database.ts';

const ids = CATALOGUE.map(({ id }) => id);

/** What the browser may say. There is no price in it, on purpose. */
export const basketInput = z.strictObject({
  cartKey: z.uuid(),
  items: z
    .array(
      z.strictObject({ id: z.enum(ids), quantity: z.number().int().min(1).max(MOST_OF_ONE_ITEM) }),
    )
    .min(1, 'Your basket is empty')
    .max(CATALOGUE.length)
    .refine((items) => new Set(items.map(({ id }) => id)).size === items.length),
  name: z.string().trim().min(1, 'Enter your name').max(100),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email('Enter an email address')),
});
export type BasketInput = z.input<typeof basketInput>;

type Line = { name: string; size: string; price: number; quantity: number };

type PurchaseRow = {
  id: string;
  lines: Line[];
  amount: number;
  name: string;
  email: string;
  forgepay_order_id: string | null;
  payment_id: string | null;
  refunded: number;
  created_at: Date;
};

export type PurchaseView = {
  id: string;
  lines: Line[];
  amount: number;
  refunded: number;
  name: string;
  status: 'WAITING' | 'PAID' | 'REFUNDED';
  parcel: string | null;
  createdAt: string;
  diary: { who: string; what: string; at: string }[];
};

export class StoreError extends Error {
  override name = 'StoreError';
}

const ASK_AGAIN_AFTER_SECONDS = 5;
const KEEP_DAYS = 30;
/** Enough for every visitor, and too few for a script to fill the database. */
const PURCHASES_PER_HOUR = 100;

export function createStore(db: StoreDatabase, forgepay: ForgePay, storeUrl: string) {
  const write = (tx: Tx, purchaseId: string, who: 'Shop' | 'ForgePay', what: string) =>
    tx.query('INSERT INTO demo_store.diary (purchase_id, who, what) VALUES ($1, $2, $3)', [
      purchaseId,
      who,
      what,
    ]);

  const find = async (tx: Tx, column: 'id' | 'cart_key' | 'forgepay_order_id', value: string) =>
    (
      await tx.query<PurchaseRow>(
        `SELECT * FROM demo_store.purchases WHERE ${column} = $1 FOR UPDATE`,
        [value],
      )
    ).rows[0];

  async function openCheckout(purchase: PurchaseRow, orderId: string, idempotencyKey?: string) {
    const page = `${storeUrl}/orders/${purchase.id}`;
    const session = await forgepay.checkoutSessions.create(
      { orderId, successUrl: page, cancelUrl: page },
      idempotencyKey ? { idempotencyKey } : {},
    );
    return session.url;
  }

  /** The shop has no regular jobs, so each purchase clears away some old ones. */
  async function forgetOldPurchases(tx: Tx) {
    const { rows } = await tx.query<{ id: string }>(
      `SELECT id FROM demo_store.purchases
       WHERE created_at < now() - make_interval(days => $1) LIMIT 50 FOR UPDATE SKIP LOCKED`,
      [KEEP_DAYS],
    );
    const ids = rows.map(({ id }) => id);
    if (ids.length > 0) {
      await tx.query('DELETE FROM demo_store.diary WHERE purchase_id = ANY($1)', [ids]);
      await tx.query('DELETE FROM demo_store.parcels WHERE purchase_id = ANY($1)', [ids]);
      await tx.query('DELETE FROM demo_store.purchases WHERE id = ANY($1)', [ids]);
    }
    await tx.query(
      `DELETE FROM demo_store.webhook_events WHERE received_at < now() - make_interval(days => $1)`,
      [KEEP_DAYS],
    );
  }

  /**
   * Steps 1 and 2: saves the purchase, creates a ForgePay order for it and
   * returns the checkout address. The shop looks up every price itself.
   */
  async function checkOut(input: z.output<typeof basketInput>) {
    const lines = input.items.map(({ id, quantity }): Line => {
      const { name, size, price } = CATALOGUE.find((product) => product.id === id)!;
      return { name, size, price, quantity };
    });
    const amount = lines.reduce((sum, { price, quantity }) => sum + price * quantity, 0);

    const purchase = await db.transaction(async (tx) => {
      await forgetOldPurchases(tx);
      const recent = await tx.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM demo_store.purchases
         WHERE created_at > now() - interval '1 hour' AND cart_key <> $1`,
        [input.cartKey],
      );
      if (recent.rows[0]!.count >= PURCHASES_PER_HOUR) {
        throw new StoreError('The demo shop is very busy. Please try again in an hour.');
      }
      const id = randomBytes(16).toString('base64url');
      const { rowCount } = await tx.query(
        `INSERT INTO demo_store.purchases (id, cart_key, lines, amount, name, email)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (cart_key) DO NOTHING`,
        [id, input.cartKey, JSON.stringify(lines), amount, input.name, input.email],
      );
      if (rowCount) await write(tx, id, 'Shop', 'Saved the basket and worked out the price');
      return (await find(tx, 'cart_key', input.cartKey))!;
    });

    // The purchase ID is the idempotency key. If the customer presses twice, or
    // the connection drops and we try again, ForgePay returns the same order.
    const order = await forgepay.orders.create(
      {
        amount: purchase.amount,
        currency: CURRENCY,
        receipt: purchase.id,
        description: purchase.lines.map((line) => `${line.quantity} × ${line.name}`).join(', '),
        customer: { name: purchase.name, email: purchase.email },
      },
      { idempotencyKey: `purchase-${purchase.id}` },
    );
    await db.transaction(async (tx) => {
      const { rowCount } = await tx.query(
        `UPDATE demo_store.purchases SET forgepay_order_id = $2
         WHERE id = $1 AND forgepay_order_id IS NULL`,
        [purchase.id, order.id],
      );
      if (rowCount) await write(tx, purchase.id, 'ForgePay', `Created order ${order.id}`);
    });
    const url = await openCheckout(purchase, order.id, `purchase-${purchase.id}-checkout`);
    return { id: purchase.id, url };
  }

  /** A checkout lasts 30 minutes. After that the customer needs a new one. */
  async function payAgain(id: string) {
    const purchase = await db.transaction((tx) => find(tx, 'id', id));
    if (!purchase?.forgepay_order_id) throw new StoreError('There is no such order.');
    if (purchase.payment_id) throw new StoreError('This order is already paid.');
    return openCheckout(purchase, purchase.forgepay_order_id);
  }

  /**
   * Steps 6 and 7: records what ForgePay says about a payment and packs the
   * parcel. The webhook and the order page can both get here at the same moment,
   * so it locks the purchase and does each thing once.
   */
  async function record(tx: Tx, payment: Payment, source: string) {
    const purchase = await find(tx, 'forgepay_order_id', payment.orderId);
    if (!purchase) return; // a payment that has nothing to do with this shop
    const { id } = purchase;

    if (payment.capturedAmount > 0 && !purchase.payment_id) {
      // Never pack on "paid" alone: it must be the right amount for this order.
      if (payment.capturedAmount !== purchase.amount || payment.currency !== CURRENCY) {
        await write(tx, id, 'Shop', 'The amount paid is wrong, so nothing was packed');
        return;
      }
      await tx.query('UPDATE demo_store.purchases SET payment_id = $2 WHERE id = $1', [
        id,
        payment.id,
      ]);
      await write(tx, id, 'ForgePay', `Confirmed payment ${payment.id} ${source}`);
      const code = `CK-${randomBytes(4).toString('hex').toUpperCase()}`;
      await tx.query('INSERT INTO demo_store.parcels (purchase_id, code) VALUES ($1, $2)', [
        id,
        code,
      ]);
      await write(tx, id, 'Shop', `Checked the amount and packed parcel ${code}`);
    }
    if (payment.refundedAmount > purchase.refunded) {
      await tx.query('UPDATE demo_store.purchases SET refunded = $2 WHERE id = $1', [
        id,
        payment.refundedAmount,
      ]);
      await write(tx, id, 'ForgePay', `Refund confirmed ${source}`);
    }
  }

  /** Step 5: a signed message has arrived. Any error makes ForgePay send it again. */
  async function receive(event: ForgePayEvent): Promise<'done' | 'repeat'> {
    // Messages can arrive in any order, so for a refund we ask for the payment
    // as it is now instead of adding amounts up ourselves.
    const refunded =
      event.type === 'refund.succeeded'
        ? await forgepay.payments.retrieve(event.data.paymentId)
        : null;

    return db.transaction(async (tx) => {
      const { rowCount } = await tx.query(
        `INSERT INTO demo_store.webhook_events (id, type) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [event.id, event.type],
      );
      if (!rowCount) return 'repeat';
      if (event.type === 'payment.succeeded') await record(tx, event.data, 'by webhook');
      if (refunded) await record(tx, refunded, 'by webhook');
      if (event.type === 'payment.failed') {
        const purchase = await find(tx, 'forgepay_order_id', event.data.orderId);
        const reason = event.data.failure?.message ?? 'No reason was given.';
        if (purchase) await write(tx, purchase.id, 'ForgePay', `A payment failed. ${reason}`);
      }
      return 'done';
    });
  }

  /**
   * What the order page shows. If no webhook has arrived yet, the shop asks
   * ForgePay itself. It never believes the browser about being paid.
   */
  async function look(id: string): Promise<PurchaseView | null> {
    const orderToAsk = await db.transaction(async (tx) => {
      const { rows } = await tx.query<{ forgepay_order_id: string }>(
        `UPDATE demo_store.purchases SET asked_at = now()
         WHERE id = $1 AND payment_id IS NULL AND forgepay_order_id IS NOT NULL
           AND (asked_at IS NULL OR asked_at < now() - make_interval(secs => $2))
         RETURNING forgepay_order_id`,
        [id, ASK_AGAIN_AFTER_SECONDS],
      );
      return rows[0]?.forgepay_order_id;
    });
    if (orderToAsk) {
      const { data } = await forgepay.payments.list({ orderId: orderToAsk });
      const paid = data.find((payment) => payment.capturedAmount > 0);
      if (paid) await db.transaction((tx) => record(tx, paid, 'when we asked'));
    }

    return db.transaction(async (tx) => {
      const { rows } = await tx.query<PurchaseRow & { code: string | null }>(
        `SELECT p.*, c.code FROM demo_store.purchases p
         LEFT JOIN demo_store.parcels c ON c.purchase_id = p.id WHERE p.id = $1`,
        [id],
      );
      const purchase = rows[0];
      if (!purchase) return null;
      const diary = await tx.query<{ who: string; what: string; at: Date }>(
        'SELECT who, what, at FROM demo_store.diary WHERE purchase_id = $1 ORDER BY id',
        [id],
      );
      const { lines, amount, refunded, name, code } = purchase;
      return {
        id,
        lines,
        amount,
        refunded,
        name,
        status: refunded >= amount ? 'REFUNDED' : purchase.payment_id ? 'PAID' : 'WAITING',
        parcel: code,
        createdAt: purchase.created_at.toISOString(),
        diary: diary.rows.map(({ who, what, at }) => ({ who, what, at: at.toISOString() })),
      };
    });
  }

  return { checkOut, payAgain, receive, look };
}
