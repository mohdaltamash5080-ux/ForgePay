'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Field, Notice, TextLink } from '@/components/ui';
import { api, RequestError } from '@/lib/api';
import { useSubmit } from '@/lib/use-submit';

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [resent, setResent] = useState<{ ok: boolean; message: string } | null>(null);
  const { onSubmit, pending, error, fields } = useSubmit(async (values) => {
    setResent(null);
    await api('/auth/login', { method: 'POST', body: values });
    router.replace('/dashboard');
  });

  async function resend() {
    try {
      const { message } = await api<{ message: string }>('/auth/resend-verification', {
        method: 'POST',
        body: { email },
      });
      setResent({ ok: true, message });
    } catch (cause) {
      if (!(cause instanceof RequestError)) throw cause;
      setResent({ ok: false, message: cause.message });
    }
  }

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Log in</h1>
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        {error && !Object.keys(fields).length && <Notice tone="danger">{error.message}</Notice>}
        {error?.code === 'EMAIL_NOT_VERIFIED' && !resent && (
          <Button variant="secondary" onClick={resend}>
            Send a new verification email
          </Button>
        )}
        {resent && <Notice tone={resent.ok ? 'success' : 'danger'}>{resent.message}</Notice>}
        <Field
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={fields.email}
        />
        <Field
          name="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          error={fields.password}
        />
        <Button type="submit" disabled={pending}>
          {pending ? 'Logging in…' : 'Log in'}
        </Button>
      </form>
      <p className="flex flex-wrap justify-between gap-3 text-sm">
        <TextLink href="/forgot-password">Forgot your password?</TextLink>
        <TextLink href="/register">Create an account</TextLink>
      </p>
    </>
  );
}
