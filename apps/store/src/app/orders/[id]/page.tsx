import type { Metadata } from 'next';
import Link from 'next/link';
import { getShop } from '@/lib/shop';
import { OrderPage } from './order';

export const metadata: Metadata = { title: 'Your order · Chai Kart', robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="mx-auto w-full max-w-4xl px-5 pt-8 pb-20 sm:px-8">
      <Link href="/" className="font-bold underline decoration-2 underline-offset-4">
        Back to the shop
      </Link>
      <OrderPage id={(await params).id} forgepayUrl={getShop().forgepayUrl} />
    </main>
  );
}
