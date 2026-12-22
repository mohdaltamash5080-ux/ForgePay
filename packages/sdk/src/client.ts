import { checkBaseUrl, DEFAULT_BASE_URL } from './address.ts';
import { ForgePayError } from './errors.ts';
import type {
  CheckoutSession,
  CheckoutSessionInput,
  List,
  ListOptions,
  NewWebhook,
  Order,
  OrderInput,
  Payment,
  PaymentDetail,
  PaymentFilter,
  PaymentLink,
  PaymentLinkInput,
  Refund,
  RefundInput,
  Webhook,
  WebhookInput,
} from './types.ts';

export type ForgePayOptions = {
  /** Where ForgePay runs, such as "http://localhost:4000" during development. */
  baseUrl?: string;
  /** How long to wait for each answer. */
  timeoutMs?: number;
  /** How often to repeat a request after a passing problem. */
  maxRetries?: number;
  /** Replaces the built-in fetch, for tests. */
  fetch?: typeof fetch;
};

export type RequestOptions = {
  /**
   * Text that is unique to this request, such as your own order number. Sending
   * it again returns the first answer instead of doing the work twice. Without
   * one, automatic retries are still safe, but a retry of your own is not.
   */
  idempotencyKey?: string;
};

const LONGEST_WAIT_MS = 20_000;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

type ErrorAnswer = {
  error?: { code: string; message: string; requestId: string; fields?: Record<string, string> };
};

/** Problems that may be gone a moment later. */
const isPassing = ({ code, status = 0 }: ForgePayError) =>
  code === 'NETWORK_ERROR' || code === 'REQUEST_IN_PROGRESS' || status === 429 || status >= 500;

/** Talks to the ForgePay API from your server. */
export class ForgePay {
  readonly #key: string;
  readonly #api: string;
  readonly #timeoutMs: number;
  readonly #maxRetries: number;
  readonly #fetch: typeof fetch;

  constructor(secretKey: string, options: ForgePayOptions = {}) {
    if ('document' in globalThis) {
      throw new TypeError('Never use a secret key in a web page. Create orders on your server.');
    }
    if (!/^fp_(test|live)_sk_\w+$/.test(secretKey ?? '')) {
      throw new TypeError('Pass a ForgePay secret key, which starts with "fp_test_sk_"');
    }
    this.#key = secretKey;
    this.#api = `${checkBaseUrl(options.baseUrl ?? DEFAULT_BASE_URL)}/api/v1`;
    this.#timeoutMs = options.timeoutMs ?? 30_000;
    this.#maxRetries = options.maxRetries ?? 2;
    this.#fetch = options.fetch ?? fetch;
  }

  readonly orders = {
    create: (input: OrderInput, options?: RequestOptions) =>
      this.#create<Order>('/orders', input, options),
    retrieve: (id: string) => this.#read<Order>('/orders', id),
  };

  readonly checkoutSessions = {
    /** Redirect the customer to the "url" of the result. It works for 30 minutes. */
    create: (input: CheckoutSessionInput, options?: RequestOptions) =>
      this.#create<CheckoutSession>('/checkout/sessions', input, options),
  };

  readonly payments = {
    list: (filter?: PaymentFilter) => this.#list<Payment>('/payments', filter),
    /** Every payment, fetching more pages as the loop needs them. */
    all: (filter?: Omit<PaymentFilter, 'cursor'>) => this.#all<Payment>('/payments', filter),
    retrieve: (id: string) => this.#read<PaymentDetail>('/payments', id),
  };

  readonly refunds = {
    create: (input: RefundInput, options?: RequestOptions) =>
      this.#create<Refund>('/refunds', input, options),
    retrieve: (id: string) => this.#read<Refund>('/refunds', id),
  };

  readonly paymentLinks = {
    create: (input: PaymentLinkInput, options?: RequestOptions) =>
      this.#create<PaymentLink>('/payment-links', input, options),
    list: (options?: ListOptions) => this.#list<PaymentLink>('/payment-links', options),
    all: () => this.#all<PaymentLink>('/payment-links'),
    retrieve: (id: string) => this.#read<PaymentLink>('/payment-links', id),
  };

  readonly webhooks = {
    create: (input: WebhookInput, options?: RequestOptions) =>
      this.#create<NewWebhook>('/webhooks', input, options),
    list: (options?: ListOptions) => this.#list<Webhook>('/webhooks', options),
  };

  async #create<T>(path: string, body: object, options: RequestOptions = {}): Promise<T> {
    const idempotencyKey = options.idempotencyKey ?? globalThis.crypto.randomUUID();
    const { data } = await this.#send<{ data: T }>(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(body),
    });
    return data;
  }

  async #read<T>(path: string, id: string): Promise<T> {
    // Without this check, an empty ID would quietly read the whole list.
    if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new TypeError('Pass a ForgePay ID');
    return (await this.#send<{ data: T }>(`${path}/${id}`)).data;
  }

  #list<T>(path: string, filter: object = {}): Promise<List<T>> {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(filter)) {
      if (value !== undefined) query.set(name, String(value));
    }
    return this.#send(query.size > 0 ? `${path}?${query}` : path);
  }

  async *#all<T>(path: string, filter: object = {}): AsyncGenerator<T, void, undefined> {
    let cursor: string | undefined;
    do {
      const page: List<T> = await this.#list<T>(path, { limit: 100, ...filter, cursor });
      yield* page.data;
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }

  async #send<T>(path: string, init: RequestInit = {}): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const { answer, error, waitMs } = await this.#attempt<T>(path, init);
      if (!error) return answer;
      if (attempt >= this.#maxRetries || !isPassing(error)) throw error;
      // The key inside "init" stays the same, so a repeat cannot act twice.
      const backoff = 500 * 2 ** attempt * (1 + Math.random() / 2);
      const wait = waitMs ?? backoff;
      if (wait > LONGEST_WAIT_MS) throw error;
      await pause(wait);
    }
  }

  async #attempt<T>(
    path: string,
    init: RequestInit,
  ): Promise<
    | { answer: T; error?: undefined; waitMs?: undefined }
    | { answer?: undefined; error: ForgePayError; waitMs?: number | undefined }
  > {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.#key}`);
    const idempotencyKey = headers.get('Idempotency-Key') ?? undefined;

    let response: Response;
    let answer: (T & ErrorAnswer) | null;
    try {
      response = await this.#fetch(this.#api + path, {
        ...init,
        headers,
        redirect: 'error', // never carry the key to another address
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
      const text = await response.text();
      answer = parse(text) as (T & ErrorAnswer) | null;
    } catch (cause) {
      const message =
        'ForgePay could not be reached, so it is not known whether this request arrived.';
      return { error: new ForgePayError('NETWORK_ERROR', message, { idempotencyKey, cause }) };
    }
    if (response.ok && answer) return { answer };

    const { code, message, requestId, fields } = answer?.error ?? {
      code: 'UNEXPECTED_ANSWER',
      message: `ForgePay gave an unexpected answer with status ${response.status}.`,
    };
    const seconds = Number(response.headers.get('Retry-After') || NaN);
    return {
      error: new ForgePayError(code, message, {
        status: response.status,
        requestId,
        fields,
        idempotencyKey,
      }),
      waitMs: Number.isFinite(seconds) ? seconds * 1000 : undefined,
    };
  }
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
