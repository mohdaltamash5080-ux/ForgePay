type Details = {
  status?: number | undefined;
  requestId?: string | undefined;
  fields?: Record<string, string> | undefined;
  idempotencyKey?: string | undefined;
  cause?: unknown;
};

/**
 * ForgePay refused a request, or could not be reached. Act on "code", which
 * never changes, and not on the message.
 */
export class ForgePayError extends Error {
  override name = 'ForgePayError';
  /** The HTTP status, or undefined if no answer arrived. */
  readonly status: number | undefined;
  /** Mention this when asking for help. */
  readonly requestId: string | undefined;
  /** What is wrong with each field, after VALIDATION_FAILED. */
  readonly fields: Record<string, string>;
  /** Use it again to repeat this exact request without doing the work twice. */
  readonly idempotencyKey: string | undefined;

  constructor(
    /** Such as "ORDER_NOT_PAYABLE", or "NETWORK_ERROR" if no answer arrived. */
    readonly code: string,
    message: string,
    details: Details = {},
  ) {
    super(message, { cause: details.cause });
    this.status = details.status;
    this.requestId = details.requestId;
    this.fields = details.fields ?? {};
    this.idempotencyKey = details.idempotencyKey;
  }
}

/** A webhook did not come from ForgePay, was changed, or is too old. */
export class ForgePaySignatureError extends Error {
  override name = 'ForgePaySignatureError';
}
