'use client';

import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { RequestError } from './api';

const neverChanges = () => () => {};

/** False in the page as the server sent it, and true once its code runs in the browser. */
const usePageReady = () =>
  useSyncExternalStore(
    neverChanges,
    () => true,
    () => false,
  );

/**
 * Runs a form's request and keeps track of waiting and errors. Give "blocked" to
 * the submit button: pressed before the page is ready, a form would be sent by
 * the browser itself instead of by "send".
 */
export function useSubmit(send: (values: Record<string, string>) => Promise<void>) {
  const ready = usePageReady();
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

  return { onSubmit, pending, blocked: pending || !ready, error, fields: error?.fields ?? {} };
}

/** Reads the token that follows "#" in an emailed link. */
export const tokenFromLink = () =>
  new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
