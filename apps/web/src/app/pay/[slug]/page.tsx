import type { Metadata } from 'next';
import { PayLink } from './pay-link';

export const metadata: Metadata = { title: 'Payment', robots: { index: false } };

export default async function PayLinkPage({ params }: { params: Promise<{ slug: string }> }) {
  return <PayLink slug={(await params).slug} />;
}
