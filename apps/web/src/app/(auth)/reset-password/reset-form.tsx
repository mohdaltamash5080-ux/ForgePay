'use client';

import { useState } from 'react';
import { Button, Field, Notice, TextLink } from '@/components/ui';
import { api } from '@/lib/api';
import { tokenFromLink, useSubmit } from '@/lib/use-submit';

export function ResetForm() {
  const [done, setDone] = useState(false);
  const { onSubmit, pending, blocked, error, fields } = useSubmit(async ({ password }) => {
    await api('/auth/reset-password', {
      method: 'POST',
      body: { token: tokenFromLink(), password },
    });
    setDone(true);
  });

  if (done) {
    return (
      <>
        <h1 className="text-2xl font-bold tracking-tight">Password changed</h1>
        <Notice tone="success">Every device was logged out. Log in with your new password.</Notice>
        <p className="text-sm">
          <TextLink href="/login">Log in</TextLink>
        </p>
      </>
    );
  }

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Choose a new password</h1>
      <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
        {error && !fields.password && (
          <Notice tone="danger">{fields.token ?? error.message}</Notice>
        )}
        <Field
          name="password"
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="At least 12 characters."
          error={fields.password}
        />
        <Button type="submit" disabled={blocked}>
          {pending ? 'Saving…' : 'Change password'}
        </Button>
      </form>
      <p className="text-sm">
        <TextLink href="/forgot-password">Request a new link</TextLink>
      </p>
    </>
  );
}
