import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ForgePay, ForgePayError, readWebhook } from '@forgepay/sdk';
import { loadCheckoutConfig } from '@forgepay/sdk/browser';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.ts';

// The real library, talking to the real API over a real connection.
let t: TestApp;
let server: Server;
let baseUrl: string;
beforeAll(async () => {
  t = await createTestApp();
  server = t.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server?.close();
  await t?.close();
});

async function merchant() {
  const { secret, merchantId } = await t.createApiClient();
  return { forgepay: new ForgePay(secret, { baseUrl }), merchantId };
}
async function pay(url: string, instrument = 'card_success') {
  const response = await fetch(`${baseUrl}/api/checkout/pay`, {
    method: 'POST',
    headers: {
      Authorization: `Checkout ${new URL(url).hash.slice(1)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ instrument }),
  });
  expect(response.status).toBe(200);
}

it('takes a payment from start to refund', async () => {
  const { forgepay } = await merchant();
  const input = { amount: 49_900, currency: 'INR', receipt: 'cart-1' } as const;
  const order = await forgepay.orders.create(input, { idempotencyKey: 'cart-1' });
  const same = await forgepay.orders.create(input, { idempotencyKey: 'cart-1' });
  expect(same.id).toBe(order.id);

  const { url } = await forgepay.checkoutSessions.create({ orderId: order.id });
  await pay(url);
  expect((await forgepay.orders.retrieve(order.id)).status).toBe('PAID');
  const { data } = await forgepay.payments.list({ orderId: order.id });
  const refund = await forgepay.refunds.create({ paymentId: data[0]!.id, amount: 9_900 });
  expect((await forgepay.refunds.retrieve(refund.id)).status).toBe('SUCCEEDED');
  const payment = await forgepay.payments.retrieve(data[0]!.id);
  expect(payment).toMatchObject({ status: 'PARTIALLY_REFUNDED', refundableAmount: 40_000 });
  expect(payment.refunds).toHaveLength(1);
});

it('explains what went wrong', async () => {
  const { forgepay } = await merchant();
  const problem = async (work: Promise<unknown>) => {
    const error = await work.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForgePayError);
    return error as ForgePayError;
  };
  const invalid = await problem(forgepay.orders.create({ amount: -1, currency: 'INR' }));
  expect(invalid).toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
  expect(invalid.fields.amount).toContain('greater than zero');
  expect(invalid.requestId).toBeTruthy();
  expect((await problem(forgepay.orders.retrieve('ord_x'))).code).toBe('NOT_FOUND');
  const wrongKey = new ForgePay(`fp_test_sk_${'x'.repeat(40)}`, { baseUrl });
  expect((await problem(wrongKey.payments.list())).code).toBe('INVALID_API_KEY');
});

it('works with links and lists', async () => {
  const { forgepay } = await merchant();
  for (const title of ['One', 'Two', 'Three']) {
    await forgepay.paymentLinks.create({ title, amount: 100, currency: 'INR' });
  }
  const first = await forgepay.paymentLinks.list({ limit: 2 });
  expect(first.data).toHaveLength(2);
  const rest = await forgepay.paymentLinks.list({ limit: 2, cursor: first.nextCursor! });
  expect(rest).toMatchObject({ data: [{ title: 'One' }], nextCursor: null });
  const titles = [];
  for await (const link of forgepay.paymentLinks.all()) titles.push(link.title);
  expect(titles).toEqual(['Three', 'Two', 'One']);
  expect(await forgepay.paymentLinks.retrieve(first.data[0]!.id)).toEqual(first.data[0]);
});

it('reads the webhooks that ForgePay sends', async () => {
  const { forgepay } = await merchant();
  const hook = await forgepay.webhooks.create({
    url: 'https://shop.example/hook',
    events: ['payment.succeeded'],
  });
  expect((await forgepay.webhooks.list()).data).toMatchObject([{ id: hook.id }]);
  expect(JSON.stringify(await forgepay.webhooks.list())).not.toContain(hook.secret);
  const order = await forgepay.orders.create({ amount: 100, currency: 'INR' });
  await pay((await forgepay.checkoutSessions.create({ orderId: order.id })).url);

  const sent = t.catchWebhooks();
  await t.webhooks.dispatch();
  const [row] = await t.db.webhookDelivery.findMany({ where: { endpointId: hook.id } });
  await sent.webhooks.deliver(row!.id);
  const { body, headers } = sent.requests[0]!;
  const event = readWebhook(body, headers['ForgePay-Signature'], hook.secret);
  expect(event).toMatchObject({ type: 'payment.succeeded', data: { orderId: order.id } });
});

it('reads the checkout settings with a public key', async () => {
  const owner = await t.createOwner('Clay House');
  const made = await owner.agent
    .post(`/api/internal/merchants/${owner.merchantId}/api-keys`)
    .set('X-CSRF-Token', owner.csrf())
    .send({ name: 'Website', kind: 'PUBLIC' });
  const config = await loadCheckoutConfig(made.body.data.key, { baseUrl });
  expect(config).toMatchObject({ merchantName: 'Clay House', currency: 'INR' });
  await expect(loadCheckoutConfig('fp_test_pk_nope', { baseUrl })).rejects.toMatchObject({
    code: 'INVALID_API_KEY',
  });
});
