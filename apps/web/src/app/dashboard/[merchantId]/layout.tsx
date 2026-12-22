import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { Shell } from './shell';

export const metadata: Metadata = { title: 'Dashboard' };

type Props = { children: ReactNode; params: Promise<{ merchantId: string }> };

export default async function DashboardLayout({ children, params }: Props) {
  const { merchantId } = await params;
  return (
    <Suspense>
      <Shell merchantId={merchantId}>{children}</Shell>
    </Suspense>
  );
}
