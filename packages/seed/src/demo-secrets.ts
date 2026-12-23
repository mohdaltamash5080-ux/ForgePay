import { createHmac } from 'node:crypto';

/**
 * Makes the demo store's API key and webhook secret from one shared secret, so
 * that only one value has to be copied between the two hosts. The store has the
 * same function in apps/store/src/lib/demo-secrets.ts.
 */
export function demoSecrets(shared: string) {
  const derive = (purpose: string) =>
    createHmac('sha256', shared).update(purpose).digest('hex').slice(0, 40);
  return { apiKey: `fp_test_sk_${derive('api-key')}`, webhookSecret: `whsec_${derive('webhook')}` };
}
