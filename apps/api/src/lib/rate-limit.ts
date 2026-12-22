import type { Deps } from '../deps.ts';
import { hashToken } from './crypto.ts';
import { ApiError } from './errors.ts';

export type RateLimit = { name: string; max: number; windowSeconds: number };

// Runs inside Redis as one step, so parallel requests cannot slip past the count.
const COUNT_HIT = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  return {count, redis.call('TTL', KEYS[1])}
`;

/**
 * Counts one attempt and refuses it once the limit is passed. If Redis is down,
 * the request is refused too: login without a limit would invite guessing.
 */
export async function enforceRateLimit(
  { redis, logger }: Deps,
  limit: RateLimit,
  subject: string,
): Promise<void> {
  // The subject may be an email address, so only its hash is kept in Redis.
  const key = `ratelimit:${limit.name}:${hashToken(subject).slice(0, 32)}`;
  let count: number;
  let ttl: number;
  try {
    [count, ttl] = (await redis.eval(COUNT_HIT, 1, key, limit.windowSeconds)) as [number, number];
  } catch (err) {
    logger.error({ err }, 'Rate limiter unavailable');
    throw new ApiError('SERVICE_UNAVAILABLE', 'Please try again in a moment.');
  }
  if (count > limit.max) {
    throw new ApiError('RATE_LIMITED', 'Too many attempts. Please wait before trying again.', {
      retryAfter: Math.max(ttl, 1),
    });
  }
}
