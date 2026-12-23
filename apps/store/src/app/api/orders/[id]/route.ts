import { answerError } from '@/lib/answer';
import { getShop } from '@/lib/shop';

/** ForgePay may have to wake up first. */
export const maxDuration = 120;

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const purchase = await getShop().store.look((await params).id);
    if (!purchase) return Response.json({ message: 'There is no such order.' }, { status: 404 });
    return Response.json(purchase);
  } catch (error) {
    return answerError(error);
  }
}
