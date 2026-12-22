'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/components/ui';

export function DocsTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Documentation" className="flex gap-1">
      {[
        { href: '/docs', label: 'Guide' },
        { href: '/docs/api', label: 'API reference' },
      ].map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={pathname === href ? 'page' : undefined}
          className={cn(
            'rounded-md px-3 py-2 text-sm font-medium text-muted hover:text-ink',
            pathname === href && 'bg-accent/12 text-accent hover:text-accent',
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
