'use client';

import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Toaster } from 'sonner';
import { RequestError } from '@/lib/api';

const isFinal = (error: Error) => error instanceof RequestError && error.code !== 'NETWORK';

export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [client] = useState(
    () =>
      new QueryClient({
        queryCache: new QueryCache({
          onError: (error) => {
            if (error instanceof RequestError && error.code === 'UNAUTHENTICATED') {
              router.replace('/login');
            }
          },
        }),
        defaultOptions: {
          // Try again after connection trouble, not after a clear "no".
          queries: { retry: (count, error) => !isFinal(error) && count < 2 },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      {children}
      <Toaster
        position="bottom-right"
        toastOptions={{
          style: {
            background: 'var(--surface)',
            color: 'var(--ink)',
            border: '1px solid var(--line)',
            borderRadius: 6,
            fontFamily: 'var(--font-sans)',
          },
        }}
      />
    </QueryClientProvider>
  );
}
