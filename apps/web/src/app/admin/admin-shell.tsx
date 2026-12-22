'use client';

import {
  Activity,
  ArrowLeftRight,
  ChartNoAxesColumn,
  Gavel,
  ScrollText,
  Store,
  TriangleAlert,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AppShell, type NavPage } from '@/components/app-shell';
import { buttonClass, ErrorState, Skeleton } from '@/components/ui';
import { AreaProvider, useMe } from '@/lib/session';

const PAGES: NavPage[] = [
  { path: '', label: 'Platform', Icon: ChartNoAxesColumn },
  { path: '/merchants', label: 'Merchants', Icon: Store },
  { path: '/disputes', label: 'Disputes', Icon: Gavel },
  { path: '/risk', label: 'Risk flags', Icon: TriangleAlert },
  { path: '/audit', label: 'Audit log', Icon: ScrollText },
  { path: '/health', label: 'System health', Icon: Activity },
];

/** The API refuses everyone else as well. This only explains it nicely. */
export function AdminShell({ children }: { children: ReactNode }) {
  const { data: me, error, refetch } = useMe();
  if (!me) {
    return (
      <main className="p-6">
        {error ? (
          <ErrorState message={error.message} onRetry={() => void refetch()} />
        ) : (
          <div role="status" aria-label="Loading the admin pages">
            <Skeleton className="h-40" />
          </div>
        )}
      </main>
    );
  }
  if (me.user.platformRole !== 'ADMIN') {
    return (
      <main className="mx-auto grid max-w-md gap-3 px-6 py-16">
        <h1 className="text-2xl font-bold tracking-tight">Page not found</h1>
        <p className="text-muted">There is nothing at this address.</p>
        <Link href="/dashboard" className={buttonClass({ className: 'justify-self-start' })}>
          Go to your dashboard
        </Link>
      </main>
    );
  }
  return (
    <AreaProvider value={{ apiBase: '/admin', csrfToken: me.csrfToken }}>
      <AppShell
        me={me}
        home="/admin"
        pages={PAGES}
        heading={<p className="px-3 font-semibold">Platform admin</p>}
        extra={
          me.merchants.length > 0
            ? { path: '/dashboard', label: 'Your business', Icon: ArrowLeftRight }
            : undefined
        }
        banner={
          <p className="border-b border-line bg-warning-tint px-4 py-2 text-sm sm:px-8">
            <strong className="font-semibold">Every business is visible here.</strong> What you
            change is written to the audit log.
          </p>
        }
      >
        {children}
      </AppShell>
    </AreaProvider>
  );
}
