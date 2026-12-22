// Creates an order through the public API and prints a checkout link to open in a
// browser. Usage: pnpm demo:checkout [amount in rupees]
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

process.loadEnvFile(resolve(import.meta.dirname, '../.env'));
const { DEMO_SECRET_KEY, PORT = '4000' } = process.env;
const amount = Math.round(Number(process.argv[2] ?? 499) * 100);

async function post(path, body) {
  const response = await fetch(`http://localhost:${PORT}/api/v1${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${DEMO_SECRET_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.data;
}

try {
  const order = await post('/orders', {
    amount,
    currency: 'INR',
    description: 'Masala chai, 250 g',
    customer: { name: 'Diya', email: 'diya@example.test' },
  });
  const { url } = await post('/checkout/sessions', { orderId: order.id });
  console.log(`Open this link to pay. It works for 30 minutes:\n\n${url}\n`);
} catch (error) {
  const cause = error.cause?.code === 'ECONNREFUSED' ? 'Start ForgePay first: pnpm dev' : '';
  console.error(`Stopped. ${cause || error.message}`);
  process.exitCode = 1;
}
