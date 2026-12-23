'use client';

import { useState } from 'react';
import { Button, Field, Notice, TextLink } from '@/components/ui';
import { api } from '@/lib/api';
import { useSubmit } from '@/lib/use-submit';

export function ForgotForm() {
  const [message, setMessage] = useState<string | null>(null);
  const { onSubmit, pending, blocked, error, fields } = useSubmit(async (values) => {
    const result = await api<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: values,
    });
    setMessage(result.message);
  });

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Reset your password</h1>
      {message ? (
        <Notice tone="success">{message}</Notice>
      ) : (
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          {error && !Object.keys(fields).length && <Notice tone="danger">{error.message}</Notice>}
          <Field
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
            hint="We will send a link that works for 30 minutes."
            error={fields.email}
          />
          <Button type="submit" disabled={blocked}>
            {pending ? 'Sending…' : 'Send reset link'}
          </Button>
        </form>
      )}
      <p className="text-sm">
        <TextLink href="/login">Back to log in</TextLink>
      </p>
    </>
  );
}
