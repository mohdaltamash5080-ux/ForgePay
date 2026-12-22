// Walks through one payment using only the public API, as a merchant's server and
// a customer's browser would. Usage: pnpm demo:payment [instrument]
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

process.loadEnvFile(resolve(import.meta.dirname, '../.env'));
const { DEMO_SECRET_KEY, PORT = '4000' } = process.env;
const instrument = process.argv[2] ?? 'card_success';

async function call(method, path, authorization, body) {
  const response = await fetch(`http://localhost:${PORT}/api${path}`, {
    method,
    headers: {
      Authorization: authorization,
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: body && JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.data;
}
const merchant = (method, path, body) =>
  call(method, `/v1${path}`, `Bearer ${DEMO_SECRET_KEY}`, body);
const rupees = (amount) => `INR ${(amount / 100).toFixed(2)}`;

try {
  const order = await merchant('POST', '/orders', { amount: 49900, currency: 'INR' });
  console.log(`1. Order created     ${order.id}  ${rupees(order.amount)}`);

  const session = await merchant('POST', '/checkout/sessions', { orderId: order.id });
  const customer = `Checkout ${new URL(session.url).hash.slice(1)}`;
  const { instruments } = await call('GET', '/checkout/session', customer);
  console.log(`2. Checkout opened   ${session.id}`);

  let { payment } = await call('POST', '/checkout/pay', customer, { instrument });
  console.log(`3. Customer pays     ${payment.id}  ${payment.status}`);
  if (payment.failure) console.log(`                     ${payment.failure.message}`);
  if (payment.status === 'PENDING') {
    console.log('                     Waiting up to 30 seconds for the provider...');
    for (let i = 0; i < 15 && payment.status === 'PENDING'; i++) {
      await new Promise((done) => setTimeout(done, 2000));
      ({ payment } = await call('GET', '/checkout/session', customer));
    }
    console.log(`                     Now ${payment.status}`);
  }

  if (payment.status === 'CAPTURED') {
    const refund = await merchant('POST', '/refunds', { paymentId: payment.id, amount: 9900 });
    console.log(`4. Refund            ${refund.id}  ${rupees(refund.amount)}  ${refund.status}`);
  }
  const { history, refundableAmount } = await merchant('GET', `/payments/${payment.id}`);
  console.log(`   History           ${history.map((change) => change.to).join(' > ')}`);
  console.log(`   Can be refunded   ${rupees(refundableAmount)}`);
  console.log(`\nOther ways to pay: ${instruments.map((i) => i.id).join(', ')}`);
} catch (error) {
  const cause = error.cause?.code === 'ECONNREFUSED' ? 'Start ForgePay first: pnpm dev' : '';
  console.error(`Stopped. ${cause || error.message}`);
  process.exitCode = 1;
}
