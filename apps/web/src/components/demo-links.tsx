'use client';

import { useLoginOptions } from '@/lib/use-login-options';
import { DemoButton } from './demo-button';
import { buttonClass } from './ui';

/** Ways to try ForgePay without an account, where this server offers them. */
export function DemoLinks() {
  const storeUrl = useLoginOptions()?.storeUrl;
  return (
    <div className="flex flex-wrap gap-3 empty:hidden">
      <DemoButton />
      {storeUrl && (
        <a href={storeUrl} className={buttonClass({ variant: 'secondary' })}>
          Buy tea at the demo store
        </a>
      )}
    </div>
  );
}
