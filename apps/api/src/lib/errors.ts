import type { ApiErrorBody, ErrorCode } from '@forgepay/contracts';
import { EngineError } from '@forgepay/engine';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  INVALID_TOKEN: 400,
  INVALID_CREDENTIALS: 401,
  TWO_FACTOR_REQUIRED: 401,
  INVALID_TWO_FACTOR_CODE: 401,
  UNAUTHENTICATED: 401,
  EMAIL_NOT_VERIFIED: 403,
  FORBIDDEN: 403,
  INVALID_ORIGIN: 403,
  INVALID_CSRF_TOKEN: 403,
  MERCHANT_SUSPENDED: 403,
  NOT_FOUND: 404,
  INVALID_API_KEY: 401,
  INSUFFICIENT_SCOPE: 403,
  LIVE_MODE_DISABLED: 403,
  IDEMPOTENCY_KEY_REQUIRED: 400,
  RETURN_URL_NOT_ALLOWED: 400,
  REQUEST_IN_PROGRESS: 409,
  ORDER_NOT_PAYABLE: 409,
  PAYMENT_IN_PROGRESS: 409,
  PAYMENT_NOT_REFUNDABLE: 409,
  LIMIT_REACHED: 409,
  NOT_DISPUTABLE: 409,
  ALREADY_DECIDED: 409,
  WEBHOOK_URL_NOT_ALLOWED: 400,
  CHECKOUT_SESSION_CLOSED: 410,
  PAYMENT_LINK_CLOSED: 410,
  IDEMPOTENCY_KEY_REUSED: 422,
  REFUND_EXCEEDS_BALANCE: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  EMAIL_UNAVAILABLE: 503,
  SERVICE_UNAVAILABLE: 503,
};

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly options: { fields?: Record<string, string>; retryAfter?: number } = {},
  ) {
    super(message);
  }
}

export const notFoundHandler: RequestHandler = () => {
  throw new ApiError('NOT_FOUND', 'There is nothing at this address.');
};

function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error;
  if (error instanceof EngineError) return new ApiError(error.code, error.message);
  if (error instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of error.issues) fields[issue.path.join('.') || 'body'] ??= issue.message;
    return new ApiError('VALIDATION_FAILED', 'Some details need fixing.', { fields });
  }
  // Raised by express.json() for malformed or oversized bodies.
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 400 || status === 413) {
    return new ApiError('VALIDATION_FAILED', 'The request body could not be read.');
  }
  return null;
}

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);
  const known = toApiError(error);
  if (!known) req.log.error({ err: error }, 'Unhandled error');

  const { code, message, options } =
    known ?? new ApiError('INTERNAL_ERROR', 'Something went wrong on our side. Please try again.');
  if (options.retryAfter) res.set('Retry-After', String(options.retryAfter));
  const body: ApiErrorBody = {
    error: {
      code,
      message,
      requestId: String(req.id),
      ...(options.fields && { fields: options.fields }),
    },
  };
  res.status(STATUS[code]).json(body);
};
