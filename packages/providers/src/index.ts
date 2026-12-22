import type { Database, Provider } from '@forgepay/db';
import { createSandboxProvider } from './sandbox.ts';
import { ProviderDisabledError, type PaymentProvider } from './types.ts';

export { createSandboxProvider, PENDING_SECONDS } from './sandbox.ts';
export * from './types.ts';

/**
 * A placeholder for a real payment company. Every call is refused. Building one
 * for real needs credentials, the official API documentation and approval.
 */
function createDisabledProvider(id: Provider): PaymentProvider {
  const refuse = async (): Promise<never> => {
    throw new ProviderDisabledError(`${id} is not available. ForgePay supports sandbox mode only.`);
  };
  return { id, instruments: [], charge: refuse, lookup: refuse, cancel: refuse, refund: refuse };
}

export type Providers = Record<Provider, PaymentProvider>;

export function createProviders(
  db: Database,
  sandboxOptions?: Parameters<typeof createSandboxProvider>[1],
): Providers {
  return {
    SANDBOX: createSandboxProvider(db, sandboxOptions),
    RAZORPAY: createDisabledProvider('RAZORPAY'),
    CASHFREE: createDisabledProvider('CASHFREE'),
    STRIPE: createDisabledProvider('STRIPE'),
  };
}
