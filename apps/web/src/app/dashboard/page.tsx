'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Logo } from '@/components/logo';
import { ErrorState, Skeleton, TextLink } from '@/components/ui';
import { useMe } from '@/lib/session';

/** Sends people on to their first business, or administrators to the platform. */
export default function DashboardEntry() {
  const router = useRouter();
  const { data: me, error, refetch } = useMe();
  const first = me?.merchants[0]?.id;
  const target = first
    ? `/dashboard/${first}`
    : me?.user.platformRole === 'ADMIN'
      ? '/admin'
      : null;

  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  return (
    <main className="mx-auto grid max-w-md gap-8 px-6 py-16">
      <Logo />
      {error && <ErrorState message={error.message} onRetry={() => void refetch()} />}
      {me && !target ? (
        <div className="grid gap-3">
          <h1 className="text-2xl font-bold tracking-tight">You are not part of a business</h1>
          <p className="text-muted">
            The dashboard shows one business at a time. Ask an owner to add you, or register a
            business of your own.
          </p>
          <p>
            <TextLink href="/account">Go to your account</TextLink>
          </p>
        </div>
      ) : (
        !error && (
          <div role="status" aria-label="Opening your dashboard">
            <Skeleton className="h-24" />
          </div>
        )
      )}
    </main>
  );
}
