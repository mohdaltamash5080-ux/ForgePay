import type { MemberRole, Merchant } from '@forgepay/db';
import type { Request, RequestHandler } from 'express';
import type { Deps } from '../deps.ts';
import { ApiError } from '../lib/errors.ts';
import { getAuth } from './session.ts';

type MerchantContext = { merchant: Merchant; role: MemberRole };

declare global {
  namespace Express {
    interface Request {
      merchantContext?: MerchantContext;
    }
  }
}

/**
 * Loads the merchant named in the URL, but only if the user belongs to it.
 * Otherwise the answer is "not found", which does not reveal that it exists.
 */
export function requireMerchant({ db }: Deps, allowedRoles?: MemberRole[]): RequestHandler {
  return async (req, _res, next) => {
    const membership = await db.merchantMember.findUnique({
      where: {
        merchantId_userId: {
          merchantId: String(req.params.merchantId),
          userId: getAuth(req).user.id,
        },
      },
      include: { merchant: true },
    });
    if (!membership) throw new ApiError('NOT_FOUND', 'Merchant not found.');
    if (allowedRoles && !allowedRoles.includes(membership.role)) {
      throw new ApiError('FORBIDDEN', 'Your role does not allow this.');
    }
    if (req.method !== 'GET' && membership.merchant.status === 'SUSPENDED') {
      throw new ApiError('MERCHANT_SUSPENDED', 'This merchant account is suspended.');
    }
    req.merchantContext = { merchant: membership.merchant, role: membership.role };
    next();
  };
}

/** For handlers behind requireMerchant. */
export function getMerchant(req: Request): MerchantContext {
  if (!req.merchantContext) throw new Error('This route is missing requireMerchant');
  return req.merchantContext;
}
