import { answerError } from '@/lib/answer';
import { getShop } from '@/lib/shop';

type Context = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Context) {
  try {
    return Response.json({ url: await getShop().store.payAgain((await params).id) });
  } catch (error) {
    return answerError(error);
  }
}
