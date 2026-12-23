'use client';

import { useState } from 'react';
import { DemoButton } from '@/components/demo-button';
import { Button, Field, Notice, TextLink } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoginOptions } from '@/lib/use-login-options';
import { useSubmit } from '@/lib/use-submit';

export function RegisterForm() {
  const options = useLoginOptions();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { onSubmit, pending, blocked, error, fields } = useSubmit(async (values) => {
    await api('/auth/register', { method: 'POST', body: values });
    setSentTo(values.email ?? '');
  });

  if (sentTo) {
    return (
      <>
        <h1 className="text-2xl font-bold tracking-tight">Check your inbox</h1>
        <p className="text-muted">
          We sent an email to <strong className="text-ink">{sentTo}</strong>. Open the link in it to
          verify your address, then log in.
        </p>
        <p className="text-sm">
          <TextLink href="/login">Go to log in</TextLink>
        </p>
      </>
    );
  }

  if (options?.signUp === false) {
    return (
      <>
        <h1 className="text-2xl font-bold tracking-tight">New accounts are closed here</h1>
        <p className="text-muted">
          ForgePay checks each email address, and this demo has no email service to do that with. To
          make your own account, run ForgePay on your computer. The project’s README explains how.
        </p>
        <DemoButton />
        <p className="text-sm">
          <TextLink href="/login">Go to log in</TextLink>
        </p>
      </>
    );
  }

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Create your account</h1>
      <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
        {error && !Object.keys(fields).length && <Notice tone="danger">{error.message}</Notice>}
        <Field name="name" label="Your name" autoComplete="name" error={fields.name} />
        <Field
          name="businessName"
          label="Business name"
          autoComplete="organization"
          error={fields.businessName}
        />
        <Field name="email" label="Email" type="email" autoComplete="email" error={fields.email} />
        <Field
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 12 characters. A short sentence works well."
          error={fields.password}
        />
        <Button type="submit" disabled={blocked}>
          {pending ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <p className="text-sm text-muted">
        Already have an account? <TextLink href="/login">Log in</TextLink>
      </p>
    </>
  );
}
