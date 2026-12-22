import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { ThemeSwitch } from '@/components/theme-switch';
import { buttonClass } from '@/components/ui';
import { DocsTabs } from './docs-tabs';

export const metadata: Metadata = {
  title: { default: 'Documentation', template: '%s · ForgePay docs' },
  description: 'How to take a simulated payment with the ForgePay API.',
};

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl px-5 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line py-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link href="/" aria-label="ForgePay home">
            <Logo />
          </Link>
          <DocsTabs />
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden sm:block">
            <ThemeSwitch />
          </span>
          <Link href="/dashboard" className={buttonClass({ variant: 'secondary', size: 'small' })}>
            Dashboard
          </Link>
        </div>
      </header>
      {children}
    </div>
  );
}
