import { API_URL, SITE_URL } from '@/lib/site';

const isHosted = SITE_URL.startsWith('https://');
export const INSTALL = `npm install ${SITE_URL}/forgepay-sdk.tgz`;

export const SDK_PAY = `import { ForgePay } from '@forgepay/sdk';

const forgepay = new ForgePay(process.env.FORGEPAY_SECRET_KEY${
  isHosted
    ? ''
    : `, {
  baseUrl: '${SITE_URL}',
}`
});

const order = await forgepay.orders.create(
  { amount: 49900, currency: 'INR', description: 'Masala chai, 250 g' },
  { idempotencyKey: 'cart-1042' },
);
const session = await forgepay.checkoutSessions.create({
  orderId: order.id,
  successUrl: 'https://shop.example/thanks',
});
// Redirect the customer to session.url`;

export const SDK_WEBHOOK = `import { readWebhook } from '@forgepay/sdk';

app.post('/webhooks', express.raw({ type: 'application/json' }), async (req, res) => {
  let event;
  try {
    const header = req.get('ForgePay-Signature');
    event = readWebhook(req.body, header, process.env.FORGEPAY_WEBHOOK_SECRET);
  } catch {
    return res.sendStatus(400); // not from ForgePay
  }
  if (event.type === 'payment.succeeded') await shipOrder(event.data.orderId);
  res.sendStatus(200);
});`;

export const CREATE_ORDER = `curl -X POST ${API_URL}/orders \\
  -H "Authorization: Bearer $FORGEPAY_SECRET_KEY" \\
  -H "Idempotency-Key: cart-1042" \\
  -H "Content-Type: application/json" \\
  -d '{
    "amount": 49900,
    "currency": "INR",
    "description": "Masala chai, 250 g",
    "customer": { "name": "Diya", "email": "diya@example.com" }
  }'`;

export const CREATE_CHECKOUT = `curl -X POST ${API_URL}/checkout/sessions \\
  -H "Authorization: Bearer $FORGEPAY_SECRET_KEY" \\
  -H "Idempotency-Key: cart-1042-pay" \\
  -H "Content-Type: application/json" \\
  -d '{ "orderId": "ord_..." }'`;

export const READ_ORDER = `curl ${API_URL}/orders/ord_... \\
  -H "Authorization: Bearer $FORGEPAY_SECRET_KEY"`;

export const REFUND = `curl -X POST ${API_URL}/refunds \\
  -H "Authorization: Bearer $FORGEPAY_SECRET_KEY" \\
  -H "Idempotency-Key: refund-1042" \\
  -H "Content-Type: application/json" \\
  -d '{ "paymentId": "pay_...", "amount": 9900, "reason": "Damaged" }'`;

export const PAYMENT_LINK = `curl -X POST ${API_URL}/payment-links \\
  -H "Authorization: Bearer $FORGEPAY_SECRET_KEY" \\
  -H "Idempotency-Key: pottery-january" \\
  -H "Content-Type: application/json" \\
  -d '{
    "title": "Pottery class",
    "amount": 75000,
    "currency": "INR",
    "maxPayments": 12
  }'`;

export const ERROR = `{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some details need fixing.",
    "requestId": "1ce63025-ab90-4d49-b4bf-d07899c72840",
    "fields": { "amount": "The amount must be greater than zero" }
  }
}`;

export const EVENT = `{
  "id": "evt_...",
  "object": "event",
  "type": "payment.succeeded",
  "mode": "TEST",
  "createdAt": "2026-12-22T10:00:00.000Z",
  "data": {
    "id": "pay_...",
    "object": "payment",
    "orderId": "ord_...",
    "amount": 49900,
    "currency": "INR",
    "status": "CAPTURED",
    ...
  }
}`;

// tests/e2e/developers.spec.ts runs this very code against a real signature.
export const RECEIVER = `import { createHmac, timingSafeEqual } from 'node:crypto';

export function isFromForgePay(rawBody, header, secret) {
  const [, time, signature] = /^t=(\\d+),v1=([0-9a-f]{64})$/.exec(header) ?? [];
  if (!signature) return false;
  if (Math.abs(Date.now() / 1000 - Number(time)) > 300) return false;
  const expected = createHmac('sha256', secret).update(time + '.' + rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}`;

export const EXPRESS = `app.post('/webhooks', express.raw({ type: 'application/json' }), async (req, res) => {
  const body = req.body.toString();
  const header = req.get('ForgePay-Signature') ?? '';
  if (!isFromForgePay(body, header, process.env.FORGEPAY_WEBHOOK_SECRET)) {
    return res.sendStatus(400);
  }
  const event = JSON.parse(body);

  // Save event.id in a column that must be unique. If it is already there, you
  // have dealt with this event before: answer 200 and stop.
  if (await isNew(event.id)) {
    if (event.type === 'payment.succeeded') await shipOrder(event.data.orderId);
  }
  res.sendStatus(200);
});`;
