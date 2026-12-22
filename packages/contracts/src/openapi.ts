import { z } from 'zod';
import {
  checkoutConfigBody,
  createPaymentLinkInput,
  createWebhookInput,
  listQuery,
  newWebhookBody,
  paymentLinkBody,
  webhookBody,
  type ApiScope,
} from './developers.ts';
import {
  createCheckoutSessionInput,
  createOrderInput,
  createRefundInput,
  listPaymentsQuery,
  newCheckoutSessionBody,
  orderBody,
  paymentBody,
  paymentDetailBody,
  refundBody,
} from './payments.ts';

// The description of the public API, built from the same rules that check real
// requests. The API serves it as openapi.json and the website shows it as a
// reference, so neither can drift away from what the API does.

export type Operation = {
  method: 'get' | 'post';
  path: string;
  tag: string;
  summary: string;
  /** Which permission a secret key needs. "public" means a public key. */
  access: ApiScope | 'public';
  input?: z.ZodType;
  query?: z.ZodObject;
  output: z.ZodType;
  isList?: boolean;
  errors: string[];
};

export const OPERATIONS: Operation[] = [
  {
    method: 'post',
    path: '/orders',
    tag: 'Orders',
    summary: 'Create an order',
    access: 'orders:write',
    input: createOrderInput,
    output: orderBody,
    errors: [],
  },
  {
    method: 'get',
    path: '/orders/{id}',
    tag: 'Orders',
    summary: 'Read an order',
    access: 'orders:read',
    output: orderBody,
    errors: ['NOT_FOUND'],
  },
  {
    method: 'post',
    path: '/checkout/sessions',
    tag: 'Checkout',
    summary: 'Start a checkout for an order',
    access: 'orders:write',
    input: createCheckoutSessionInput,
    output: newCheckoutSessionBody,
    errors: ['NOT_FOUND', 'ORDER_NOT_PAYABLE', 'RETURN_URL_NOT_ALLOWED'],
  },
  {
    method: 'get',
    path: '/checkout/config',
    tag: 'Checkout',
    summary: 'Read the shop name, colour and payment methods from a web page',
    access: 'public',
    output: checkoutConfigBody,
    errors: [],
  },
  {
    method: 'get',
    path: '/payments',
    tag: 'Payments',
    summary: 'List payments, newest first',
    access: 'payments:read',
    query: listPaymentsQuery,
    output: paymentBody,
    isList: true,
    errors: [],
  },
  {
    method: 'get',
    path: '/payments/{id}',
    tag: 'Payments',
    summary: 'Read a payment with its history and refunds',
    access: 'payments:read',
    output: paymentDetailBody,
    errors: ['NOT_FOUND'],
  },
  {
    method: 'post',
    path: '/refunds',
    tag: 'Refunds',
    summary: 'Refund all or part of a payment',
    access: 'refunds:write',
    input: createRefundInput,
    output: refundBody,
    errors: ['NOT_FOUND', 'PAYMENT_NOT_REFUNDABLE', 'REFUND_EXCEEDS_BALANCE'],
  },
  {
    method: 'get',
    path: '/refunds/{id}',
    tag: 'Refunds',
    summary: 'Read a refund',
    access: 'refunds:read',
    output: refundBody,
    errors: ['NOT_FOUND'],
  },
  {
    method: 'post',
    path: '/payment-links',
    tag: 'Payment links',
    summary: 'Create a payment link',
    access: 'payment_links:write',
    input: createPaymentLinkInput,
    output: paymentLinkBody,
    errors: [],
  },
  {
    method: 'get',
    path: '/payment-links',
    tag: 'Payment links',
    summary: 'List payment links, newest first',
    access: 'payment_links:read',
    query: listQuery,
    output: paymentLinkBody,
    isList: true,
    errors: [],
  },
  {
    method: 'get',
    path: '/payment-links/{id}',
    tag: 'Payment links',
    summary: 'Read a payment link',
    access: 'payment_links:read',
    output: paymentLinkBody,
    errors: ['NOT_FOUND'],
  },
  {
    method: 'post',
    path: '/webhooks',
    tag: 'Webhooks',
    summary: 'Create a webhook',
    access: 'webhooks:write',
    input: createWebhookInput,
    output: newWebhookBody,
    errors: ['WEBHOOK_URL_NOT_ALLOWED', 'LIMIT_REACHED'],
  },
  {
    method: 'get',
    path: '/webhooks',
    tag: 'Webhooks',
    summary: 'List webhooks, newest first',
    access: 'webhooks:read',
    query: listQuery,
    output: webhookBody,
    isList: true,
    errors: [],
  },
];

/** The HTTP status that goes with each error the public API can give. */
export const PUBLIC_ERRORS: { code: string; status: number; meaning: string }[] = [
  {
    code: 'VALIDATION_FAILED',
    status: 400,
    meaning: 'Something in the request is wrong. "fields" says what.',
  },
  {
    code: 'IDEMPOTENCY_KEY_REQUIRED',
    status: 400,
    meaning: 'A POST came without an Idempotency-Key header.',
  },
  {
    code: 'RETURN_URL_NOT_ALLOWED',
    status: 400,
    meaning: 'The return address is not on the list in Settings.',
  },
  {
    code: 'WEBHOOK_URL_NOT_ALLOWED',
    status: 400,
    meaning: 'The webhook address is not https, or is not reachable from the internet.',
  },
  { code: 'INVALID_API_KEY', status: 401, meaning: 'The key is missing, wrong, or was revoked.' },
  { code: 'INSUFFICIENT_SCOPE', status: 403, meaning: 'The key lacks the permission it needs.' },
  { code: 'LIVE_MODE_DISABLED', status: 403, meaning: 'Live keys do not work. Use a test key.' },
  { code: 'MERCHANT_SUSPENDED', status: 403, meaning: 'The account is suspended.' },
  { code: 'NOT_FOUND', status: 404, meaning: 'Nothing with that ID belongs to you.' },
  { code: 'ORDER_NOT_PAYABLE', status: 409, meaning: 'The order is paid, expired or cancelled.' },
  {
    code: 'PAYMENT_NOT_REFUNDABLE',
    status: 409,
    meaning: 'The payment was not captured, or nothing is left to refund.',
  },
  {
    code: 'REQUEST_IN_PROGRESS',
    status: 409,
    meaning: 'The first request with this Idempotency-Key is still running. Wait and repeat it.',
  },
  { code: 'LIMIT_REACHED', status: 409, meaning: 'You already have as many as are allowed.' },
  {
    code: 'IDEMPOTENCY_KEY_REUSED',
    status: 422,
    meaning: 'This Idempotency-Key belongs to a different request.',
  },
  {
    code: 'REFUND_EXCEEDS_BALANCE',
    status: 422,
    meaning: 'The refund is larger than what is left of the payment.',
  },
  {
    code: 'RATE_LIMITED',
    status: 429,
    meaning: 'Too many requests. Wait for the seconds given in Retry-After.',
  },
  { code: 'INTERNAL_ERROR', status: 500, meaning: 'Our fault. Repeat with the same key.' },
  { code: 'SERVICE_UNAVAILABLE', status: 503, meaning: 'Try again in a moment.' },
];

export type JsonSchema = {
  type?: string;
  description?: string;
  enum?: string[];
  const?: string;
  format?: string;
  default?: unknown;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  additionalProperties?: JsonSchema | boolean;
};

export function toSchema(type: z.ZodType): JsonSchema {
  const schema = z.toJSONSchema(type, { io: 'input' });
  delete schema.$schema;
  return schema as JsonSchema;
}

const COMMON = ['INVALID_API_KEY', 'RATE_LIMITED'];
const POST_ONLY = [
  'VALIDATION_FAILED',
  'IDEMPOTENCY_KEY_REQUIRED',
  'IDEMPOTENCY_KEY_REUSED',
  'REQUEST_IN_PROGRESS',
];

export function createOpenApi(serverUrl: string) {
  const paths: Record<string, Record<string, object>> = {};
  for (const op of OPERATIONS) {
    const isPost = op.method === 'post';
    const output = toSchema(op.output);
    const parameters: object[] = [];
    if (op.path.includes('{id}')) {
      parameters.push({ name: 'id', in: 'path', required: true, schema: { type: 'string' } });
    }
    if (isPost) {
      parameters.push({
        name: 'Idempotency-Key',
        in: 'header',
        required: true,
        description: 'Text that is unique to this request. Repeat it to retry safely.',
        schema: { type: 'string', maxLength: 255 },
      });
    }
    for (const [name, schema] of Object.entries(op.query ? toSchema(op.query).properties! : {})) {
      parameters.push({ name, in: 'query', required: false, schema });
    }

    const codes = [
      ...COMMON,
      ...(op.access === 'public' ? [] : ['INSUFFICIENT_SCOPE']),
      ...(isPost ? POST_ONLY : op.query ? ['VALIDATION_FAILED'] : []),
      ...op.errors,
    ];
    const responses: Record<string, object> = {
      [isPost ? 201 : 200]: {
        description: 'Success',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: op.isList
                ? {
                    data: { type: 'array', items: output },
                    nextCursor: { type: ['string', 'null'] },
                  }
                : { data: output },
              required: op.isList ? ['data', 'nextCursor'] : ['data'],
            },
          },
        },
      },
    };
    for (const { code, status } of PUBLIC_ERRORS) {
      if (!codes.includes(code)) continue;
      const earlier = responses[status] as { description: string } | undefined;
      responses[status] = {
        description: earlier ? `${earlier.description}, ${code}` : code,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
      };
    }

    (paths[op.path] ??= {})[op.method] = {
      tags: [op.tag],
      summary: op.summary,
      ...(op.access !== 'public' && { description: `Needs the "${op.access}" permission.` }),
      security: [{ [op.access === 'public' ? 'publicKey' : 'secretKey']: [] }],
      ...(parameters.length > 0 && { parameters }),
      ...(op.input && {
        requestBody: {
          required: true,
          content: { 'application/json': { schema: toSchema(op.input) } },
        },
      }),
      responses,
    };
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'ForgePay API',
      version: '1',
      description: 'A payment gateway simulator. No real money moves.',
    },
    servers: [{ url: serverUrl }],
    paths,
    components: {
      securitySchemes: {
        secretKey: { type: 'http', scheme: 'bearer', description: 'fp_test_sk_... (server only)' },
        publicKey: { type: 'http', scheme: 'bearer', description: 'fp_test_pk_...' },
      },
      schemas: {
        Error: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message', 'requestId'],
              properties: {
                code: { type: 'string', enum: PUBLIC_ERRORS.map(({ code }) => code) },
                message: { type: 'string' },
                requestId: { type: 'string' },
                fields: { type: 'object', additionalProperties: { type: 'string' } },
              },
            },
          },
        },
      },
    },
  };
}
