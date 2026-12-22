import { ForgePaySignatureError, readWebhook, type ForgePayEvent } from '@forgepay/sdk';
import { getShop } from '@/lib/shop';

/** ForgePay calls this. Anyone else could too, so the signature comes first. */
export async function POST(request: Request) {
  const { store, webhookSecret } = getShop();
  const body = await request.text(); // exactly as it arrived
  let event: ForgePayEvent;
  try {
    event = readWebhook(body, request.headers.get('ForgePay-Signature'), webhookSecret);
  } catch (error) {
    if (!(error instanceof ForgePaySignatureError)) throw error;
    return Response.json({ message: error.message }, { status: 400 });
  }
  return Response.json({ result: await store.receive(event) });
}
