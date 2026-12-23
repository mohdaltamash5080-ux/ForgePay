'use client';

import { useState } from 'react';
import { Button, Notice, TextLink } from '@/components/ui';
import { api } from '@/lib/api';
import { tokenFromLink, useSubmit } from '@/lib/use-submit';

// Waits for a click, because some email scanners open every link they see and
// would otherwise use up the single-use token.
export function VerifyForm() {
  const [done, setDone] = useState(false);
  const { onSubmit, pending, blocked, error } = useSubmit(async () => {
    await api('/auth/verify-email', { method: 'POST', body: { token: tokenFromLink() } });
    setDone(true);
  });

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Verify your email</h1>
      {done ? (
        <>
          <Notice tone="success">Your email address is verified.</Notice>
          <p className="text-sm">
            <TextLink href="/login">Continue to log in</TextLink>
          </p>
        </>
      ) : (
        <form method="post" onSubmit={onSubmit} className="grid gap-4">
          {error ? (
            <Notice tone="danger">
              {error.fields.token ?? error.message} You can get a new link by logging in.
            </Notice>
          ) : (
            <p className="text-muted">One click confirms that this address is yours.</p>
          )}
          <Button type="submit" disabled={blocked}>
            {pending ? 'Verifying…' : 'Verify my email'}
          </Button>
          {error && (
            <p className="text-sm">
              <TextLink href="/login">Go to log in</TextLink>
            </p>
          )}
        </form>
      )}
    </>
  );
}
