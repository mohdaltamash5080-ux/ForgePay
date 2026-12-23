'use client';

import type { CurrentUser, RecoveryCodes, TwoFactorSetup } from '@forgepay/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
import { encode } from 'uqr';
import { CopyButton } from '@/components/copy-value';
import { Dialog } from '@/components/dialog';
import { Button, Field, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { useSubmit } from '@/lib/use-submit';

type Props = { me: CurrentUser; onChange: () => Promise<void> };

/** How someone logs in: their password, and a second step if they want one. */
export function LoginSecurity({ me, onChange }: Props) {
  const [open, setOpen] = useState<'password' | 'on' | 'off' | null>(null);
  const { shared, twoFactorEnabled } = me.user;
  const dialog = (name: typeof open) => ({
    me,
    open: open === name,
    onClose: () => setOpen(null),
    onDone: onChange,
  });

  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold">Login</h2>
      {shared ? (
        <p className="max-w-prose text-muted">
          Many visitors share this demo account, so its password and login settings cannot be
          changed.
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-md border border-line bg-surface">
          <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="grid gap-0.5">
              <span className="font-medium">Password</span>
              <span className="text-sm text-muted">Changing it logs out your other devices.</span>
            </div>
            <Button variant="secondary" onClick={() => setOpen('password')}>
              Change password
            </Button>
          </li>
          <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="grid max-w-md gap-0.5">
              <span className="font-medium">Two-step login</span>
              <span className="text-sm text-muted">
                {twoFactorEnabled
                  ? 'On. Your password alone is not enough to log in.'
                  : 'Off. Add a code from your phone, so that a stolen password is not enough.'}
              </span>
            </div>
            <Button variant="secondary" onClick={() => setOpen(twoFactorEnabled ? 'off' : 'on')}>
              {twoFactorEnabled ? 'Switch off' : 'Set up'}
            </Button>
          </li>
        </ul>
      )}
      <PasswordDialog {...dialog('password')} />
      <SetUpDialog {...dialog('on')} />
      <SwitchOffDialog {...dialog('off')} />
    </section>
  );
}

type DialogProps = {
  me: CurrentUser;
  open: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
};

function Actions({
  pending,
  label,
  onClose,
}: {
  pending: boolean;
  label: string;
  onClose(): void;
}) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button variant="secondary" onClick={onClose}>
        Cancel
      </Button>
      <Button type="submit" disabled={pending}>
        {label}
      </Button>
    </div>
  );
}

/** Each form lives inside its dialog, so closing one forgets what was typed. */
function PasswordDialog({ open, onClose, ...rest }: DialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()} title="Change your password">
      <PasswordForm onClose={onClose} {...rest} />
    </Dialog>
  );
}

function PasswordForm({ me, onClose, onDone }: Omit<DialogProps, 'open'>) {
  const { onSubmit, pending, error, fields } = useSubmit(async (body) => {
    await api('/auth/change-password', { method: 'POST', body, csrfToken: me.csrfToken });
    onClose();
    toast.success('Password changed. Your other devices were logged out.');
    await onDone();
  });
  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
      {error && !Object.keys(fields).length && <Notice tone="danger">{error.message}</Notice>}
      <Field
        name="currentPassword"
        label="Current password"
        type="password"
        autoComplete="current-password"
        error={fields.currentPassword}
      />
      <Field
        name="newPassword"
        label="New password"
        type="password"
        autoComplete="new-password"
        hint="At least 12 characters. A short sentence works well."
        error={fields.newPassword}
      />
      <Actions pending={pending} label="Change password" onClose={onClose} />
    </form>
  );
}

function SwitchOffDialog({ open, onClose, ...rest }: DialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Switch off two-step login?"
      description="After this, your password alone is enough to log in."
    >
      <SwitchOffForm onClose={onClose} {...rest} />
    </Dialog>
  );
}

function SwitchOffForm({ me, onClose, onDone }: Omit<DialogProps, 'open'>) {
  const { onSubmit, pending, error, fields } = useSubmit(async (body) => {
    await api('/auth/two-factor/disable', { method: 'POST', body, csrfToken: me.csrfToken });
    onClose();
    toast.success('Two-step login is off');
    await onDone();
  });
  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
      {error && !Object.keys(fields).length && <Notice tone="danger">{error.message}</Notice>}
      <Field
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        error={fields.password}
      />
      <Field
        name="code"
        label="Code from your app, or a recovery code"
        autoComplete="one-time-code"
        error={fields.code}
      />
      <Actions pending={pending} label="Switch off" onClose={onClose} />
    </form>
  );
}

function SetUpDialog({ open, onClose, ...rest }: DialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()} title="Set up two-step login">
      <SetUp onClose={onClose} {...rest} />
    </Dialog>
  );
}

function SetUp({ me, onClose, onDone }: Omit<DialogProps, 'open'>) {
  const { csrfToken } = me;
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const start = useSubmit(async (body) => {
    setSetup(await api('/auth/two-factor/setup', { method: 'POST', body, csrfToken }));
  });
  const confirm = useSubmit(async (body) => {
    const made = await api<RecoveryCodes>('/auth/two-factor/enable', {
      method: 'POST',
      body,
      csrfToken,
    });
    setCodes(made.recoveryCodes);
    await onDone();
  });

  if (codes) return <Codes codes={codes} onClose={onClose} />;
  const { onSubmit, pending, error, fields } = setup ? confirm : start;
  return (
    // The key gives the second step a fresh form.
    <form
      method="post"
      key={setup ? 'code' : 'password'}
      onSubmit={onSubmit}
      noValidate
      className="grid gap-4"
    >
      {error && !Object.keys(fields).length && <Notice tone="danger">{error.message}</Notice>}
      {setup ? (
        <>
          <p className="text-sm text-muted">
            Scan this with an authenticator app, such as Google Authenticator or Microsoft
            Authenticator. Then type the code it shows.
          </p>
          <QrCode text={setup.uri} />
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Type the key in instead</summary>
            <code className="mt-2 block break-all">{setup.secret.match(/.{4}/g)?.join(' ')}</code>
          </details>
          <Field
            name="code"
            label="Six-digit code"
            inputMode="numeric"
            autoComplete="one-time-code"
            error={fields.code}
          />
        </>
      ) : (
        <Field
          name="password"
          label="Your password"
          type="password"
          autoComplete="current-password"
          hint="So that nobody else can do this on a computer you left open."
          error={fields.password}
        />
      )}
      <Actions pending={pending} label={setup ? 'Switch on' : 'Continue'} onClose={onClose} />
    </form>
  );
}

/** Always dark on white, because many cameras cannot read the reverse. */
function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { border: 3 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
    .join('');
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR code for your authenticator app"
      shapeRendering="crispEdges"
      className="size-48 justify-self-center rounded-md border border-line"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

function Codes({ codes, onClose }: { codes: string[]; onClose: () => void }) {
  return (
    <div className="grid gap-4">
      <p className="rounded-md bg-warning-tint px-3 py-2.5 text-sm">
        <strong className="font-semibold">Two-step login is on. Save these codes now.</strong> Each
        one logs you in once if you lose your phone. ForgePay will not show them again.
      </p>
      <ul
        aria-label="Recovery codes"
        className="grid gap-1 rounded-md border border-line bg-page p-3 font-mono text-sm sm:grid-cols-2"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap justify-between gap-2">
        <CopyButton value={codes.join('\n')} label="Copy the recovery codes" />
        <Button onClick={onClose}>I have saved them</Button>
      </div>
    </div>
  );
}
