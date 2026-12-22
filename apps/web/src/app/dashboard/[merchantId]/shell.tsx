'use client';

import {
  ArrowLeftRight,
  BookOpen,
  ChartNoAxesColumn,
  KeyRound,
  Link2,
  LogOut,
  Menu,
  RotateCcw,
  Settings,
  UserRound,
  Users,
  Webhook,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Dialog } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { ThemeSwitch } from '@/components/theme-switch';
import { Button, buttonClass, cn, ErrorState, FilterSelect, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { MerchantProvider, useMe, useMerchant } from '@/lib/session';

const PAGES: { path: string; label: string; Icon: LucideIcon }[] = [
  { path: '', label: 'Overview', Icon: ChartNoAxesColumn },
  { path: '/payments', label: 'Transactions', Icon: ArrowLeftRight },
  { path: '/refunds', label: 'Refunds', Icon: RotateCcw },
  { path: '/customers', label: 'Customers', Icon: Users },
  { path: '/payment-links', label: 'Payment links', Icon: Link2 },
  { path: '/api-keys', label: 'API keys', Icon: KeyRound },
  { path: '/webhooks', label: 'Webhooks', Icon: Webhook },
  { path: '/settings', label: 'Settings', Icon: Settings },
];

const itemClass =
  'flex min-h-10 w-full items-center gap-3 rounded-md px-3 text-sm font-medium text-muted hover:bg-line/50 hover:text-ink';

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const { me, merchant, home } = useMerchant();
  const pathname = usePathname();
  const router = useRouter();

  async function logOut() {
    await api('/auth/logout', { method: 'POST', csrfToken: me.csrfToken });
    // A full page load clears everything this person could see from memory.
    window.location.assign('/login');
  }

  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <Link href={home} onClick={onNavigate} className="px-3 pt-2" aria-label="ForgePay overview">
        <Logo />
      </Link>
      {me.merchants.length > 1 ? (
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
      )}
      <nav aria-label="Dashboard" className="grid gap-1">
        {PAGES.map(({ path, label, Icon }) => {
          const href = home + path;
          const current = path ? pathname.startsWith(href) : pathname === home;
          return (
            <Link
              key={label}
              href={href}
              onClick={onNavigate}
              aria-current={current ? 'page' : undefined}
              className={cn(itemClass, current && 'bg-accent/12 text-accent hover:text-accent')}
            >
              <Icon aria-hidden="true" className="size-4.5" />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto grid gap-1">
        <Link href="/docs" className={itemClass}>
          <BookOpen aria-hidden="true" className="size-4.5" />
          Documentation
        </Link>
        <Link href="/account" className={itemClass}>
          <UserRound aria-hidden="true" className="size-4.5" />
          <span className="truncate">{me.user.name}</span>
        </Link>
        <button type="button" onClick={logOut} className={itemClass}>
          <LogOut aria-hidden="true" className="size-4.5" />
          Log out
        </button>
        <div className="px-3 pt-3">
          <ThemeSwitch />
        </div>
      </div>
    </div>
  );
}

function MobileMenu() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label="Open menu">
          <Menu aria-hidden="true" className="size-5" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] overflow-y-auto border-r border-line bg-surface"
        >
          <Dialog.Title className="sr-only">Menu</Dialog.Title>
          <Dialog.Close
            aria-label="Close menu"
            className={buttonClass({
              variant: 'ghost',
              size: 'icon',
              className: 'absolute top-4 right-3',
            })}
          >
            <X aria-hidden="true" className="size-5" />
          </Dialog.Close>
          <Navigation onNavigate={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Shell({ merchantId, children }: { merchantId: string; children: ReactNode }) {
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

  return (
    <MerchantProvider
      value={{
        me,
        merchant,
        home: `/dashboard/${merchant.id}`,
        apiBase: `/merchants/${merchant.id}`,
      }}
    >
      <div className="lg:grid lg:grid-cols-[15rem_1fr]">
        <aside className="sticky top-0 hidden h-dvh overflow-y-auto border-r border-line bg-surface lg:block">
          <Navigation />
        </aside>
        <div className="min-w-0">
          <header className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2 lg:hidden">
            <MobileMenu />
            <Logo />
          </header>
          <p className="border-b border-line bg-warning-tint px-4 py-2 text-sm sm:px-8">
            <strong className="font-semibold">Test mode.</strong> Everything here is simulated. No
            real money moves.
          </p>
          {merchant.status === 'SUSPENDED' && (
            <p role="alert" className="bg-danger px-4 py-2 text-sm font-medium text-page sm:px-8">
              This business is suspended. You can look, but not make changes or take payments.
            </p>
          )}
          <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:px-8 sm:py-8">{children}</main>
        </div>
      </div>
    </MerchantProvider>
  );
}
