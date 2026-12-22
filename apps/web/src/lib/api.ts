import type { ApiErrorBody, ApiSuccessBody, ErrorCode } from '@forgepay/contracts';

export class RequestError extends Error {
  constructor(
    message: string,
    readonly code: ErrorCode | 'NETWORK',
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

type Options = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: object;
  csrfToken?: string;
  idempotencyKey?: string;
  /** Set on the hosted checkout, which uses a token instead of a login. */
  checkoutToken?: string;
  /** Which part of the API to call. Payment links need no login at all. */
  area?: 'internal' | 'checkout';
};

/** Calls the ForgePay API and returns its data, or throws a RequestError. */
export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const { method = 'GET', body, csrfToken, idempotencyKey, checkoutToken } = options;
  const headers: Record<string, string> = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  if (checkoutToken) headers.Authorization = `Checkout ${checkoutToken}`;
  const area = options.area ?? (checkoutToken ? 'checkout' : 'internal');

  let response: Response;
  try {
    response = await fetch(`/api/${area}${path}`, {
      method,
      headers,
      ...(body && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new RequestError('We could not reach ForgePay. Check your connection.', 'NETWORK');
  }
  if (response.status === 204) return undefined as T;

  const result = (await response.json().catch(() => null)) as
    ApiSuccessBody<T> | ApiErrorBody | null;
  if (result && 'error' in result) {
    throw new RequestError(result.error.message, result.error.code, result.error.fields);
  }
  if (!response.ok || !result) {
    throw new RequestError('ForgePay is not responding. Please try again shortly.', 'NETWORK');
  }
  return result.data;
}

/** For pages that anyone may open. A body makes it a POST. */
export const visitorApi = <T>(path: string, body?: object) =>
  api<T>(path, { area: 'checkout', ...(body && { method: 'POST', body }) });
