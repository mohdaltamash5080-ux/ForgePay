import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/components/logo';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto grid min-h-dvh max-w-md content-start gap-10 px-6 py-10 sm:content-center">
      <Link href="/" aria-label="ForgePay home" className="justify-self-start">
        <Logo />
      </Link>
      <main className="grid gap-6">{children}</main>
      <p className="text-sm text-muted">Sandbox only. No real money moves through ForgePay.</p>
    </div>
  );
}
