'use client';

import {
  ArrowLeftRight,
  ChartNoAxesColumn,
  KeyRound,
  Link2,
  RotateCcw,
  Settings,
  ShieldCheck,
  TrendingUp,
  Users,
  Webhook,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell, type NavPage } from '@/components/app-shell';
import { buttonClass, ErrorState, FilterSelect, Skeleton } from '@/components/ui';
import { AreaProvider, MerchantProvider, useMe } from '@/lib/session';

const PAGES: NavPage[] = [
  { path: '', label: 'Overview', Icon: ChartNoAxesColumn },
  { path: '/payments', label: 'Transactions', Icon: ArrowLeftRight },
  { path: '/refunds', label: 'Refunds', Icon: RotateCcw },
  { path: '/customers', label: 'Customers', Icon: Users },
  { path: '/analytics', label: 'Analytics', Icon: TrendingUp },
  { path: '/payment-links', label: 'Payment links', Icon: Link2 },
  { path: '/api-keys', label: 'API keys', Icon: KeyRound },
  { path: '/webhooks', label: 'Webhooks', Icon: Webhook },
  { path: '/settings', label: 'Settings', Icon: Settings },
];

export function Shell({ merchantId, children }: { merchantId: string; children: ReactNode }) {
  const router = useRouter();
  const { data: me, error, refetch } = useMe();
  if (!me) {
    return (
      <main className="p-6">
        {error ? (
          <ErrorState message={error.message} onRetry={() => void refetch()} />
        ) : (
          <div role="status" aria-label="Loading the dashboard">
            <Skeleton className="h-40" />
          </div>
        )}
      </main>
    );
  }
  const merchant = me.merchants.find(({ id }) => id === merchantId);
  if (!merchant) {
    return (
      <main className="mx-auto grid max-w-md gap-3 px-6 py-16">
        <h1 className="text-2xl font-bold tracking-tight">Business not found</h1>
        <p className="text-muted">It may not exist, or you may not have access to it.</p>
        <Link href="/dashboard" className={buttonClass({ className: 'justify-self-start' })}>
          Go to your dashboard
        </Link>
      </main>
    );
  }

  const heading =
    me.merchants.length > 1 ? (
      <FilterSelect
        label="Business"
        value={merchant.id}
        onChange={(event) => router.push(`/dashboard/${event.target.value}`)}
      >
        {me.merchants.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </FilterSelect>
    ) : (
      <p className="truncate px-3 font-semibold">{merchant.name}</p>
    );
  const home = `/dashboard/${merchant.id}`;
  const apiBase = `/merchants/${merchant.id}`;

  return (
    <MerchantProvider value={{ me, merchant, home, apiBase }}>
      <AreaProvider value={{ apiBase, csrfToken: me.csrfToken }}>
        <AppShell
          me={me}
          home={home}
          pages={PAGES}
          heading={heading}
          extra={
            me.user.platformRole === 'ADMIN'
              ? { path: '/admin', label: 'Platform admin', Icon: ShieldCheck }
              : undefined
          }
          banner={
            <>
              <p className="border-b border-line bg-warning-tint px-4 py-2 text-sm sm:px-8">
                <strong className="font-semibold">Test mode.</strong> Everything here is simulated.
                No real money moves.
              </p>
              {merchant.status === 'SUSPENDED' && (
                <p
                  role="alert"
                  className="bg-danger px-4 py-2 text-sm font-medium break-words text-page sm:px-8"
                >
                  This business is suspended. You can look, but not make changes or take payments.
                  {merchant.suspensionReason && ` Reason: ${merchant.suspensionReason}`}
                </p>
              )}
            </>
          }
        >
          {children}
        </AppShell>
      </AreaProvider>
    </MerchantProvider>
  );
}
