export const DEFAULT_BASE_URL = 'https://forgepay.vercel.app';

/** Keys must not travel unencrypted, except to a server on the same computer. */
export function checkBaseUrl(text: string): string {
  const url = new URL(text);
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
    throw new TypeError('baseUrl must start with https://');
  }
  return url.origin;
}
