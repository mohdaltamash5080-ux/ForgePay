import { payInput } from '@forgepay/contracts';
import { cancelCheckoutPayment, getCheckout, payCheckout } from '@forgepay/engine';
import { Router, type Request } from 'express';
import type { Deps } from '../../deps.ts';
import { hashToken } from '../../lib/crypto.ts';
import { ApiError } from '../../lib/errors.ts';
import { enforceRateLimit } from '../../lib/rate-limit.ts';

const PER_IP = { name: 'checkout-ip', max: 240, windowSeconds: 60 };
const PAY_PER_CHECKOUT = { name: 'checkout-pay', max: 20, windowSeconds: 600 };

/**
 * What the hosted checkout page calls from the customer's browser. The token
 * travels in a header, never in a cookie, so other sites cannot act with it.
 */
export function checkoutRoutes(deps: Deps): Router {
  const { engine, producer, logger } = deps;
  const router = Router();

  router.use(async (req, _res, next) => {
    await enforceRateLimit(deps, PER_IP, req.ip ?? 'unknown');
    next();
  });

  const tokenHash = (req: Request) => {
    const token = /^Checkout ([\w-]{43})$/.exec(req.get('authorization') ?? '')?.[1];
    if (!token) throw new ApiError('NOT_FOUND', 'Checkout not found.');
    return hashToken(token);
  };

  router.get('/session', async (req, res) => {
    res.json({ data: await getCheckout(engine, tokenHash(req)) });
  });

  router.post('/pay', async (req, res) => {
    const hash = tokenHash(req);
    const { instrument } = payInput.parse(req.body);
    await enforceRateLimit(deps, PAY_PER_CHECKOUT, hash);
    const payment = await payCheckout(engine, hash, instrument);
    if (payment.status === 'PENDING') {
      const { id: paymentId, merchantId, mode, expiresAt } = payment;
      // If this fails, the worker's regular sweep closes the payment instead.
      await producer
        .scheduleExpiry({ paymentId, merchantId, mode }, expiresAt)
        .catch((err: unknown) => logger.error({ err, paymentId }, 'Expiry timer not set'));
    }
    res.json({ data: await getCheckout(engine, hash) });
  });

  router.post('/cancel', async (req, res) => {
    const hash = tokenHash(req);
    await cancelCheckoutPayment(engine, hash);
    res.json({ data: await getCheckout(engine, hash) });
  });

  return router;
}
