import type { Metadata } from 'next';
import { Checkout } from './checkout';

export const metadata: Metadata = {
  title: 'Checkout',
  robots: { index: false },
};

export default function CheckoutPage() {
  return <Checkout />;
}
