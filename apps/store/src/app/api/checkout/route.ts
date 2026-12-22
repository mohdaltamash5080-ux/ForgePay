import { answerError } from '@/lib/answer';
import { getShop } from '@/lib/shop';
import { basketInput } from '@/lib/store';

export async function POST(request: Request) {
  try {
    const input = basketInput.parse(await request.json());
    return Response.json(await getShop().store.checkOut(input), { status: 201 });
  } catch (error) {
    return answerError(error);
  }
}
