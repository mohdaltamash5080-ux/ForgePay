'use client';

import { useRouter } from 'next/navigation';
import { useState, type ComponentProps } from 'react';
import { toast } from 'sonner';
import { api, RequestError } from '@/lib/api';
import { useLoginOptions } from '@/lib/use-login-options';
import { Button } from './ui';

/** Opens the shared demo account. Shows nothing where the demo is closed. */
export function DemoButton(props: Pick<ComponentProps<typeof Button>, 'variant' | 'className'>) {
  const router = useRouter();
  const options = useLoginOptions();
  const [pending, setPending] = useState(false);
  if (!options?.demo) return null;

  async function open() {
    setPending(true);
    try {
      await api('/auth/demo', { method: 'POST' });
      router.push('/dashboard');
    } catch (cause) {
      if (!(cause instanceof RequestError)) throw cause;
      toast.error(cause.message);
      setPending(false);
    }
  }
  return (
    <Button {...props} disabled={pending} onClick={open}>
      {pending ? 'Opening the demo…' : 'Explore the demo shop'}
    </Button>
  );
}
