import type {
  CheckoutConfigBody,
  createCheckoutSessionInput,
  createOrderInput,
  createPaymentLinkInput,
  createRefundInput,
  createWebhookInput,
  newCheckoutSessionBody,
  NewWebhookBody,
  OrderBody,
  PaymentBody,
  PaymentDetailBody,
  PaymentLinkBody,
  RefundBody,
  WebhookBody,
  WebhookEventType,
} from '@forgepay/contracts';
import { signWebhook } from '@forgepay/webhooks';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { loadCheckoutConfig, openCheckout } from '../src/browser.ts';
import * as sdk from '../src/index.ts';
import { ForgePay, ForgePayError, ForgePaySignatureError, readWebhook } from '../src/index.ts';

type Input<T extends { _zod: { input: unknown } }> = T['_zod']['input'];
type Output<T extends { _zod: { output: unknown } }> = T['_zod']['output'];

it('has exactly the types the API uses', () => {
  expectTypeOf<sdk.Order>().toEqualTypeOf<OrderBody>();
  expectTypeOf<sdk.OrderInput>().toEqualTypeOf<Input<typeof createOrderInput>>();
  expectTypeOf<sdk.CheckoutSession>().toEqualTypeOf<Output<typeof newCheckoutSessionBody>>();
  expectTypeOf<sdk.CheckoutSessionInput>().toEqualTypeOf<
    Input<typeof createCheckoutSessionInput>
  >();
  expectTypeOf<sdk.Payment>().toEqualTypeOf<PaymentBody>();
  expectTypeOf<sdk.PaymentDetail['refunds']>().toEqualTypeOf<PaymentDetailBody['refunds']>();
  expectTypeOf<sdk.PaymentDetail['history']>().toEqualTypeOf<PaymentDetailBody['history']>();
  expectTypeOf<sdk.Refund>().toEqualTypeOf<RefundBody>();
  expectTypeOf<sdk.RefundInput>().toEqualTypeOf<Input<typeof createRefundInput>>();
  expectTypeOf<sdk.PaymentLink>().toEqualTypeOf<PaymentLinkBody>();
  expectTypeOf<sdk.PaymentLinkInput>().toEqualTypeOf<Input<typeof createPaymentLinkInput>>();
  expectTypeOf<sdk.Webhook>().toEqualTypeOf<WebhookBody>();
  expectTypeOf<sdk.NewWebhook['secret']>().toEqualTypeOf<NewWebhookBody['secret']>();
  expectTypeOf<sdk.WebhookInput>().toEqualTypeOf<Input<typeof createWebhookInput>>();
  expectTypeOf<sdk.EventType>().toEqualTypeOf<WebhookEventType>();
  expectTypeOf<sdk.CheckoutConfig>().toEqualTypeOf<CheckoutConfigBody>();
});

const KEY = `fp_test_sk_${'a'.repeat(40)}`;
type Answer = { status?: number; body?: unknown; headers?: Record<string, string> } | Error;

/** A client whose requests get these answers, in this order. */
function client(...answers: Answer[]) {
  const calls: { url: string; init: RequestInit; headers: Headers }[] = [];
  const fake = async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init, headers: new Headers(init.headers) });
    const answer = answers[calls.length - 1] ?? { body: { data: {} } };
    if (answer instanceof Error) throw answer;
    const { status = 200, body = { data: { id: 'ord_1' } }, headers = {} } = answer;
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(text, { status, headers });
  };
  return { calls, forgepay: new ForgePay(KEY, { fetch: fake as typeof fetch }) };
}
const refusal = (status: number, code: string, headers = {}): Answer => ({
  status,
  headers,
  body: { error: { code, message: 'No.', requestId: 'req_1', fields: { amount: 'Too small' } } },
});
const ORDER = { amount: 100, currency: 'INR' } as const;

/** Lets waits pass at once, and notes how long they were. */
function skipWaits() {
  const waits: number[] = [];
  vi.stubGlobal('setTimeout', (work: () => void, ms: number) => {
    waits.push(ms);
    queueMicrotask(work);
  });
  return waits;
}
afterEach(() => vi.unstubAllGlobals());

describe('requests', () => {
  it('repeats after passing problems, always with the same idempotency key', async () => {
    const waits = skipWaits();
    const { calls, forgepay } = client(
      new TypeError('fetch failed'),
      refusal(503, 'SERVICE_UNAVAILABLE'),
      { status: 201 },
    );
    expect(await forgepay.orders.create(ORDER)).toEqual({ id: 'ord_1' });
    expect(calls).toHaveLength(3);
    const keys = new Set(calls.map((call) => call.headers.get('Idempotency-Key')));
    expect(keys.size).toBe(1);
    expect([...keys][0]).toMatch(/^[\w-]{36}$/);
    expect(waits[1]).toBeGreaterThan(waits[0]! / 1.5);
  });

  it('does as Retry-After says, unless that is very long', async () => {
    const waits = skipWaits();
    const limited = client(refusal(429, 'RATE_LIMITED', { 'Retry-After': '3' }), {});
    await limited.forgepay.orders.retrieve('ord_1');
    expect(waits).toEqual([3000]);
    const long = client(refusal(429, 'RATE_LIMITED', { 'Retry-After': '600' }));
    await expect(long.forgepay.orders.retrieve('ord_1')).rejects.toMatchObject({ status: 429 });
    expect(long.calls).toHaveLength(1);
  });

  it('does not repeat a request that was refused for good', async () => {
    const { calls, forgepay } = client(refusal(400, 'VALIDATION_FAILED'));
    const error = await forgepay.orders.create(ORDER, { idempotencyKey: 'cart-1' }).catch((e) => e);
    expect(error).toBeInstanceOf(ForgePayError);
    expect(error).toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 400,
      requestId: 'req_1',
      fields: { amount: 'Too small' },
      idempotencyKey: 'cart-1',
    });
    expect(calls).toHaveLength(1);
  });

  it('gives up after three tries, saying how to continue', async () => {
    skipWaits();
    const down = new TypeError('fetch failed');
    const { calls, forgepay } = client(down, down, down, down);
    await expect(
      forgepay.refunds.create({ paymentId: 'pay_1' }, { idempotencyKey: 'refund-1' }),
    ).rejects.toMatchObject({ code: 'NETWORK_ERROR', idempotencyKey: 'refund-1', cause: down });
    expect(calls).toHaveLength(3);
  });

  it('copes with answers that are not JSON, such as a sleeping server page', async () => {
    skipWaits();
    const page: Answer = { status: 502, body: '<h1>Bad gateway</h1>' };
    const { forgepay } = client(page, page, page);
    await expect(forgepay.payments.list()).rejects.toMatchObject({ code: 'UNEXPECTED_ANSWER' });
    const odd = client({ status: 200, body: '<h1>Hello</h1>' });
    await expect(odd.forgepay.payments.list()).rejects.toBeInstanceOf(ForgePayError);
  });

  it('walks through every page', async () => {
    const { calls, forgepay } = client(
      { body: { data: [{ id: 'a' }, { id: 'b' }], nextCursor: 'next' } },
      { body: { data: [{ id: 'c' }], nextCursor: null } },
    );
    const ids = [];
    for await (const { id } of forgepay.payments.all({ status: 'CAPTURED' })) ids.push(id);
    expect(ids).toEqual(['a', 'b', 'c']);
    expect(calls[1]!.url).toContain('/api/v1/payments?limit=100&status=CAPTURED&cursor=next');
  });

  it('refuses IDs that would change the address', async () => {
    const { calls, forgepay } = client();
    for (const id of ['', '../refunds', 'a?b', undefined as never]) {
      await expect(forgepay.orders.retrieve(id)).rejects.toThrow(TypeError);
    }
    expect(calls).toHaveLength(0);
  });
});

describe('keeping the secret key secret', () => {
  it('never shows it when the client is printed, and never follows a redirect', async () => {
    const { calls, forgepay } = client();
    const { inspect } = await import('node:util');
    expect(inspect(forgepay, { depth: 5, showHidden: true })).not.toContain(KEY);
    expect(JSON.stringify(forgepay)).not.toContain(KEY);
    await forgepay.payments.list();
    expect(calls[0]!.init.redirect).toBe('error');
  });

  it('refuses web pages, public keys and unencrypted addresses', () => {
    expect(() => new ForgePay('fp_test_pk_abc')).toThrow('secret key');
    expect(() => new ForgePay(undefined as never)).toThrow('secret key');
    expect(() => new ForgePay(KEY, { baseUrl: 'http://shop.example' })).toThrow('https');
    expect(() => new ForgePay(KEY, { baseUrl: 'http://localhost.evil.example' })).toThrow('https');
    expect(() => new ForgePay(KEY, { baseUrl: 'http://localhost:4000' })).not.toThrow();
    vi.stubGlobal('document', {});
    expect(() => new ForgePay(KEY)).toThrow('Never use a secret key in a web page');
  });

  it('warns loudly about a secret key in browser code', async () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    await expect(loadCheckoutConfig(KEY)).rejects.toThrow('Revoke it');
    expect(fetched).not.toHaveBeenCalled();
  });

  it('opens only ForgePay checkouts', () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    openCheckout('https://forgepay.vercel.app/checkout#abc');
    expect(assign).toHaveBeenCalledOnce();
    for (const url of [
      'javascript:alert(1)',
      'https://x.example/other',
      'http://x.example/checkout#a',
    ]) {
      expect(() => openCheckout(url)).toThrow();
    }
    expect(assign).toHaveBeenCalledOnce();
  });
});

describe('webhooks', () => {
  const secret = 'whsec_example';
  const body = JSON.stringify({ id: 'evt_1', type: 'payment.succeeded', data: { id: 'पे_1' } });
  const now = new Date();
  const header = signWebhook(secret, body, now);

  it('reads what ForgePay really signs, as text or bytes', () => {
    expect(readWebhook(body, header, secret)).toMatchObject({ id: 'evt_1' });
    expect(readWebhook(Buffer.from(body), header, secret)).toMatchObject({ data: { id: 'पे_1' } });
  });

  it('refuses anything else', () => {
    const refuses = (...args: Parameters<typeof readWebhook>) =>
      expect(() => readWebhook(...args)).toThrow(ForgePaySignatureError);
    refuses(`${body} `, header, secret);
    refuses(body, header, 'whsec_other');
    refuses(body, null, secret);
    refuses(body, 't=1', secret);
    refuses(body, header, secret, { now: new Date(now.getTime() + 301_000) });
    refuses(body, header.replace(/t=\d+/, 't=9999999999'), secret);
    expect(() => readWebhook(body, header, '')).toThrow('secret is missing');
    expect(() => readWebhook(JSON.parse(body), header, secret)).toThrow('raw body');
  });
});
