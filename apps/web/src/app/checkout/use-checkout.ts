'use client';

import type { CheckoutView } from '@forgepay/contracts';
import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { api } from '@/lib/api';

function watchHash(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

/** The secret after "#" in the checkout link. Null until the page is running. */
export const useCheckoutToken = () =>
  useSyncExternalStore(
    watchHash,
    () => window.location.hash.slice(1),
    () => null,
  );

export const useCheckout = (token: string | null) =>
  useQuery({
    queryKey: ['checkout', token],
    queryFn: () => api<CheckoutView>('/session', { checkoutToken: token! }),
    enabled: Boolean(token),
    // While a payment is pending, ask for news every two seconds.
    refetchInterval: ({ state }) => (state.data?.payment?.status === 'PENDING' ? 2_000 : false),
  });

/** Adds the order ID to the merchant's return address. Only web addresses are used. */
export function returnLink(url: string | null, orderId: string): string | null {
  if (!url || !/^https?:\/\//.test(url)) return null;
  const link = new URL(url);
  link.searchParams.set('order_id', orderId);
  return link.href;
}
