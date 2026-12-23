'use client';

import type { CurrentUser, SessionSummary } from '@forgepay/contracts';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Dialog } from '@/components/dialog';
import { Logo } from '@/components/logo';
import { ThemeSwitch } from '@/components/theme-switch';
import { Button, Notice, Skeleton } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { api, RequestError } from '@/lib/api';
import { LoginSecurity } from './login-security';

type Data = { me: CurrentUser; sessions: SessionSummary[] };

async function loadAccount(): Promise<Data> {
  const [me, sessions] = await Promise.all([
    api<CurrentUser>('/auth/me'),
    api<SessionSummary[]>('/auth/sessions'),
  ]);
  return { me, sessions };
}

function describeDevice(userAgent: string | null): string {
  if (!userAgent) return 'Unknown device';
  const find = (names: [RegExp, string][]) => names.find(([test]) => test.test(userAgent))?.[1];
  const browser = find([
    [/Edg\//, 'Edge'],
    [/OPR\//, 'Opera'],
    [/Firefox\//, 'Firefox'],
    [/Chrome\//, 'Chrome'],
    [/Safari\//, 'Safari'],
  ]);
  const system = find([
    [/Android/, 'Android'],
    [/iPhone|iPad/, 'iOS'],
    [/Windows/, 'Windows'],
    [/Mac OS X/, 'macOS'],
    [/Linux/, 'Linux'],
  ]);
  return [browser ?? 'Unknown browser', system && `on ${system}`].filter(Boolean).join(' ');
}

export function Account() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const handleError = useCallback(
    (cause: unknown) => {
      if (!(cause instanceof RequestError)) throw cause;
      if (cause.code === 'UNAUTHENTICATED') router.replace('/login');
      else setError(cause.message);
    },
    [router],
  );

  useEffect(() => {
    loadAccount().then(setData).catch(handleError);
  }, [handleError]);

  const reload = () => loadAccount().then(setData).catch(handleError);

  async function change(path: string, method: 'POST' | 'DELETE') {
    if (!data) return;
    setPending(true);
    setError(null);
    try {
      await api(path, { method, csrfToken: data.me.csrfToken });
      if (path === '/auth/logout') router.replace('/login');
      else setData(await loadAccount());
    } catch (cause) {
      handleError(cause);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-10 px-6 py-8">
      <header className="flex items-center justify-between gap-4">
        <Link href="/dashboard" aria-label="Back to the dashboard">
          <Logo />
        </Link>
        <Button
          variant="secondary"
          disabled={!data || pending}
          onClick={() => change('/auth/logout', 'POST')}
        >
          Log out
        </Button>
      </header>

      <main className="grid gap-10">
        {error && <Notice tone="danger">{error}</Notice>}
        {!data && !error && (
          <div role="status" aria-label="Loading your account" className="grid gap-4">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-28" />
            <Skeleton className="h-40" />
          </div>
        )}
        {data && (
          <>
            <div className="grid gap-1">
              <h1 className="text-2xl font-bold tracking-tight">{data.me.user.name}</h1>
              <p className="break-all text-muted">{data.me.user.email}</p>
              {data.me.user.platformRole === 'ADMIN' && (
                <p>
                  Platform administrator.{' '}
                  <Link
                    href="/admin"
                    className="font-medium text-accent underline underline-offset-4"
                  >
                    Open the admin pages
                  </Link>
                </p>
              )}
            </div>

            <section className="grid gap-3">
              <h2 className="text-lg font-semibold">Businesses</h2>
              {data.me.merchants.length === 0 ? (
                <p className="text-muted">You do not belong to a business.</p>
              ) : (
                <ul className="divide-y divide-line rounded-md border border-line bg-surface">
                  {data.me.merchants.map((merchant) => (
                    <li key={merchant.id} className="grid gap-0.5 px-4 py-3">
                      <Link
                        href={`/dashboard/${merchant.id}`}
                        className="font-medium text-accent hover:underline"
                      >
                        {merchant.name}
                      </Link>
                      <span className="text-sm text-muted">
                        {merchant.role === 'OWNER' ? 'You are an owner' : 'You are a member'}
                        {merchant.status === 'SUSPENDED' && '. This business is suspended'}
                      </span>
                      <code className="text-sm break-all text-muted">{merchant.id}</code>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <LoginSecurity me={data.me} onChange={reload} />

            <section className="grid gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Where you are logged in</h2>
                {data.sessions.length > 1 && (
                  <Button
                    variant="secondary"
                    disabled={pending}
                    onClick={() => setConfirming(true)}
                  >
                    Log out all other devices
                  </Button>
                )}
              </div>
              <ul className="divide-y divide-line rounded-md border border-line bg-surface">
                {data.sessions.map((session) => (
                  <li
                    key={session.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="grid gap-0.5">
                      <span className="font-medium">{describeDevice(session.userAgent)}</span>
                      <span className="text-sm text-muted">
                        Last active {formatDateTime(session.lastSeenAt)} from{' '}
                        {session.ipAddress ?? 'an unknown address'}
                      </span>
                    </div>
                    {session.current ? (
                      <span className="text-sm font-medium text-success">This device</span>
                    ) : (
                      <Button
                        variant="secondary"
                        disabled={pending}
                        aria-label={`Log out ${describeDevice(session.userAgent)}`}
                        onClick={() => change(`/auth/sessions/${session.id}`, 'DELETE')}
                      >
                        Log out
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              <Dialog
                open={confirming}
                onOpenChange={setConfirming}
                title="Log out all other devices?"
                description="They will need your password to get back in. This device stays logged in."
              >
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" onClick={() => setConfirming(false)}>
                    Keep them logged in
                  </Button>
                  <Button
                    variant="danger"
                    onClick={() => {
                      setConfirming(false);
                      void change('/auth/sessions/revoke-others', 'POST');
                    }}
                  >
                    Log out other devices
                  </Button>
                </div>
              </Dialog>
            </section>

            <section className="grid justify-items-start gap-3">
              <h2 className="text-lg font-semibold">Theme</h2>
              <ThemeSwitch />
            </section>
          </>
        )}
      </main>
    </div>
  );
}
