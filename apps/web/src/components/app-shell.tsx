'use client';

import { BookOpen, LogOut, Menu, UserRound, X, type LucideIcon } from 'lucide-react';
import type { CurrentUser } from '@forgepay/contracts';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Dialog } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { Logo } from './logo';
import { ThemeSwitch } from './theme-switch';
import { Button, buttonClass, cn } from './ui';

export type NavPage = { path: string; label: string; Icon: LucideIcon };

type Props = {
  me: CurrentUser;
  /** Start of every address in the menu, such as "/dashboard/mer_123". */
  home: string;
  pages: NavPage[];
  /** What the menu says it is about: a business, or the platform. */
  heading: ReactNode;
  /** One more link, to the other side of ForgePay. */
  extra?: NavPage | undefined;
  banner: ReactNode;
  children: ReactNode;
};

const itemClass =
  'flex min-h-10 w-full items-center gap-3 rounded-md px-3 text-sm font-medium text-muted hover:bg-line/50 hover:text-ink';

type NavigationProps = Omit<Props, 'banner' | 'children'> & { onNavigate?: () => void };

function Navigation({ me, home, pages, heading, extra, onNavigate }: NavigationProps) {
  const pathname = usePathname();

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
      {heading}
      <nav aria-label="Dashboard" className="grid gap-1">
        {pages.map(({ path, label, Icon }) => {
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
        {extra && (
          <Link href={extra.path} className={itemClass}>
            <extra.Icon aria-hidden="true" className="size-4.5" />
            {extra.label}
          </Link>
        )}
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

function MobileMenu(props: NavigationProps) {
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
          <Navigation {...props} onNavigate={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The menu and frame around the merchant dashboard and the admin pages. */
export function AppShell({ banner, children, ...navigation }: Props) {
  return (
    <div className="lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="sticky top-0 hidden h-dvh overflow-y-auto border-r border-line bg-surface lg:block">
        <Navigation {...navigation} />
      </aside>
      <div className="min-w-0">
        <header className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2 lg:hidden">
          <MobileMenu {...navigation} />
          <Logo />
        </header>
        {banner}
        <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:px-8 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
