import { checkBaseUrl, DEFAULT_BASE_URL } from './address.ts';
import { ForgePayError } from './errors.ts';
import type { CheckoutConfig } from './types.ts';

export { ForgePayError } from './errors.ts';
export type { CheckoutConfig } from './types.ts';

/** Sends the customer to a checkout that your server has created. */
export function openCheckout(url: string): void {
  const { pathname, hash, origin } = new URL(url);
  checkBaseUrl(origin);
  if (pathname !== '/checkout' || !hash) throw new TypeError('That is not a ForgePay checkout');
  // Spelled out, so that projects without browser types can use this package too.
  (globalThis as unknown as { location: { assign(url: string): void } }).location.assign(url);
}

/** Reads your shop's name, colour and payment methods, using a public key. */
export async function loadCheckoutConfig(
  publicKey: string,
  { baseUrl = DEFAULT_BASE_URL }: { baseUrl?: string } = {},
): Promise<CheckoutConfig> {
  if (/^fp_\w+_sk_/.test(publicKey)) {
    throw new TypeError(
      'This is a secret key, and everyone can read what is in a web page. Revoke it in your ForgePay dashboard now, and use a public key here.',
    );
  }
  let response: Response;
  try {
    response = await fetch(`${checkBaseUrl(baseUrl)}/api/v1/checkout/config`, {
      headers: { Authorization: `Bearer ${publicKey}` },
    });
  } catch (cause) {
    throw new ForgePayError('NETWORK_ERROR', 'ForgePay could not be reached.', { cause });
  }
  const answer = (await response.json().catch(() => null)) as {
    data?: CheckoutConfig;
    error?: { code: string; message: string; requestId: string };
  } | null;
  if (!response.ok || !answer?.data) {
    const { code = 'UNEXPECTED_ANSWER', message = 'ForgePay gave an unexpected answer.' } =
      answer?.error ?? {};
    throw new ForgePayError(code, message, {
      status: response.status,
      requestId: answer?.error?.requestId,
    });
  }
  return answer.data;
}
