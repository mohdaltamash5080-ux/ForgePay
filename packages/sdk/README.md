# @forgepay/sdk

Take simulated payments with [ForgePay](https://forgepay.vercel.app) from your own JavaScript or TypeScript code. It has no dependencies and needs Node.js 20 or newer. No real money moves.

It is not on npm. Install the package file that the ForgePay website offers:

```bash
npm install https://forgepay.vercel.app/forgepay-sdk.tgz
```

## Take a payment

On your server:

```js
import { ForgePay } from '@forgepay/sdk';

const forgepay = new ForgePay(process.env.FORGEPAY_SECRET_KEY);

const order = await forgepay.orders.create(
  { amount: 49900, currency: 'INR', description: 'Masala chai, 250 g' },
  { idempotencyKey: `cart-${cartId}` },
);
const session = await forgepay.checkoutSessions.create({
  orderId: order.id,
  successUrl: 'https://shop.example/thanks',
});
// Redirect the customer to session.url
```

Amounts are whole numbers in the smallest unit, so `49900` is ₹499.00. Work the amount out on your server, never in the browser.

## Hear about payments

```js
import express from 'express';
import { readWebhook } from '@forgepay/sdk';

app.post('/webhooks', express.raw({ type: 'application/json' }), async (req, res) => {
  let event;
  try {
    event = readWebhook(
      req.body,
      req.get('ForgePay-Signature'),
      process.env.FORGEPAY_WEBHOOK_SECRET,
    );
  } catch {
    return res.sendStatus(400); // not from ForgePay
  }
  // The same event can arrive twice: skip any event.id you already dealt with.
  if (event.type === 'payment.succeeded') await shipOrder(event.data.orderId);
  res.sendStatus(200);
});
```

## Everything else

| Call                                                 | What it does                    |
| ---------------------------------------------------- | ------------------------------- |
| `orders.create`, `orders.retrieve`                   | Create or read an order         |
| `checkoutSessions.create`                            | Start a checkout                |
| `payments.list`, `payments.all`, `payments.retrieve` | Read payments                   |
| `refunds.create`, `refunds.retrieve`                 | Refund all or part of a payment |
| `paymentLinks.create`, `.list`, `.all`, `.retrieve`  | Work with payment links         |
| `webhooks.create`, `webhooks.list`                   | Work with webhooks              |

`all` is for loops: `for await (const payment of forgepay.payments.all()) { … }`.

**Errors.** A refused request throws a `ForgePayError` with a `code` such as `ORDER_NOT_PAYABLE`, and `fields` that say what to fix.

**Retries.** Lost connections, server errors and "too many requests" are tried twice more by themselves. The same idempotency key is sent each time, so nothing happens twice. If it still fails, the error has the `idempotencyKey`, so you can repeat the request later.

**In a web page,** use `@forgepay/sdk/browser` with a public key. The main package refuses to run there, because it needs your secret key.

```js
import { loadCheckoutConfig, openCheckout } from '@forgepay/sdk/browser';

const { merchantName, brandColor } = await loadCheckoutConfig('fp_test_pk_…');
openCheckout(urlFromYourServer);
```
