import { answerError } from '@/lib/answer';
import { getShop } from '@/lib/shop';
import { basketInput } from '@/lib/store';

/** ForgePay may have to wake up first. */
export const maxDuration = 120;

export async function POST(request: Request) {
  try {
    const input = basketInput.parse(await request.json());
    return Response.json(await getShop().store.checkOut(input), { status: 201 });
  } catch (error) {
    return answerError(error);
  }
}
