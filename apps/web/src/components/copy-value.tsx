'use client';

import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from './ui';

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      toast.error('Your browser did not allow copying. Select the text instead.');
    }
  }
  const Icon = copied ? Check : Copy;
  return (
    <Button variant="secondary" size="small" onClick={copy} aria-label={label}>
      <Icon aria-hidden="true" className="size-4" />
      <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
    </Button>
  );
}

/** Something secret that is on screen for the first and last time. */
export function OneTimeSecret({ name, value }: { name: string; value: string }) {
  return (
    <div className="grid gap-3">
      <p className="rounded-md bg-warning-tint px-3 py-2.5 text-sm">
        <strong className="font-semibold">Copy it now.</strong> ForgePay will not show this {name}{' '}
        again. Keep it on your server, never in a web page or on GitHub.
      </p>
      <code className="block rounded-md border border-line bg-page p-3 text-sm break-all">
        {value}
      </code>
      <div>
        <CopyButton value={value} label={`Copy the ${name}`} />
      </div>
    </div>
  );
}
