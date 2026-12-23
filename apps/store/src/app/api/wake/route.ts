import { getShop } from '@/lib/shop';

export const maxDuration = 90;

/**
 * On a free plan ForgePay sleeps when nobody visits, and needs a minute to
 * start. The shop page calls this at once, while the shopper is still choosing.
 */
export async function POST() {
  await getShop().wakeForgePay();
  return new Response(null, { status: 204 });
}
