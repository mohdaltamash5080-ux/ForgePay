'use client';

import { useState, type FormEvent } from 'react';
import { RequestError } from './api';

/** Runs a form's request and keeps track of waiting and errors. */
export function useSubmit(send: (values: Record<string, string>) => Promise<void>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<RequestError | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(
      [...new FormData(event.currentTarget)].map(([key, value]) => [key, String(value)]),
    );
    setPending(true);
    setError(null);
    try {
      await send(values);
    } catch (cause) {
      if (!(cause instanceof RequestError)) throw cause;
      setError(cause);
    } finally {
      setPending(false);
    }
  }

  return { onSubmit, pending, error, fields: error?.fields ?? {} };
}

/** Reads the token that follows "#" in an emailed link. */
export const tokenFromLink = () =>
  new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
