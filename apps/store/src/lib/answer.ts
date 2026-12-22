import { ForgePayError } from '@forgepay/sdk';
import { ZodError } from 'zod';
import { StoreError } from './store.ts';

/** Turns a problem into an answer the page can show. Details stay on the server. */
export function answerError(error: unknown): Response {
  if (error instanceof ZodError || error instanceof SyntaxError) {
    const fields: Record<string, string> = {};
    if (error instanceof ZodError) {
      for (const { path, message } of error.issues) fields[path.join('.')] ??= message;
    }
    return Response.json({ message: 'Some details need fixing.', fields }, { status: 400 });
  }
  if (error instanceof StoreError) {
    return Response.json({ message: error.message, fields: {} }, { status: 409 });
  }
  if (error instanceof ForgePayError && error.code === 'ORDER_NOT_PAYABLE') {
    const message = 'This order can no longer be paid. Please order again.';
    return Response.json({ message, fields: {} }, { status: 409 });
  }
  // eslint-disable-next-line no-console -- the host collects this as the error log
  console.error(error);
  const message = 'We could not reach the payment service. You were not charged. Please try again.';
  return Response.json({ message, fields: {} }, { status: 502 });
}
