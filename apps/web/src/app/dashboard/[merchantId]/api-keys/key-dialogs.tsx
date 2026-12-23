'use client';

import type { ApiKeyRow, NewApiKey } from '@forgepay/contracts';
import { useState, type FormEvent } from 'react';
import { CopyButton, OneTimeSecret } from '@/components/copy-value';
import { Dialog } from '@/components/dialog';
import { Button, cn, Field, Notice } from '@/components/ui';
import { RequestError } from '@/lib/api';
import { useChange } from '@/lib/use-change';

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

const PERMISSIONS = [
  { name: 'Orders and checkout', read: 'orders:read', write: 'orders:write' },
  { name: 'Payments', read: 'payments:read' },
  { name: 'Refunds', read: 'refunds:read', write: 'refunds:write' },
  { name: 'Payment links', read: 'payment_links:read', write: 'payment_links:write' },
  { name: 'Webhooks', read: 'webhooks:read', write: 'webhooks:write' },
];
// Enough to take a payment and look it up. Refunds are left for people to add.
const USUAL = new Set(['orders:read', 'orders:write', 'payments:read']);

function KeyReady({ made }: { made: NewApiKey }) {
  if (made.kind === 'SECRET') return <OneTimeSecret name="secret key" value={made.key} />;
  return (
    <div className="grid gap-3">
      <code className="block rounded-md border border-line bg-page p-3 text-sm break-all">
        {made.key}
      </code>
      <div>
        <CopyButton value={made.key} label="Copy the public key" />
      </div>
    </div>
  );
}

export function NewKeyDialog({ open, onOpenChange }: Props) {
  const [kind, setKind] = useState<'SECRET' | 'PUBLIC'>('SECRET');
  const create = useChange<NewApiKey, object>((body) => ({ path: '/api-keys', body }));
  const fields = create.error instanceof RequestError ? create.error.fields : {};

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    create.mutate({ name: String(form.get('name')), kind, scopes: form.getAll('scopes') });
  }
  function change(next: boolean) {
    onOpenChange(next);
    if (!next) {
      create.reset();
      setKind('SECRET');
    }
  }

  return (
    <Dialog open={open} onOpenChange={change} title={create.data ? 'Your new key' : 'New API key'}>
      {create.data ? (
        <KeyReady made={create.data} />
      ) : (
        <form method="post" onSubmit={submit} noValidate className="grid gap-5">
          {create.error && Object.keys(fields).length === 0 && (
            <Notice tone="danger">{create.error.message}</Notice>
          )}
          <Field
            name="name"
            label="Name"
            placeholder="Online shop"
            hint="So you can tell your keys apart."
            maxLength={60}
            error={fields.name}
          />
          <div role="group" aria-label="Kind of key" className="grid grid-cols-2 gap-1.5">
            {(['SECRET', 'PUBLIC'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={kind === value}
                onClick={() => setKind(value)}
                className={cn(
                  'min-h-11 rounded-md border border-line px-2 text-sm font-semibold hover:border-muted',
                  kind === value && 'border-ink bg-ink text-page hover:border-ink',
                )}
              >
                {value === 'SECRET' ? 'Secret, for a server' : 'Public, for a page'}
              </button>
            ))}
          </div>
          {kind === 'SECRET' && (
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">What it may do</legend>
              {PERMISSIONS.map(({ name, read, write }) => (
                <div key={name} className="flex items-center justify-between gap-4 text-sm">
                  <span>{name}</span>
                  <span className="flex gap-4">
                    <Permission group={name} label="View" value={read} />
                    {write ? (
                      <Permission group={name} label="Change" value={write} />
                    ) : (
                      <span className="w-20" />
                    )}
                  </span>
                </div>
              ))}
              {fields.scopes && <p className="text-sm text-danger">{fields.scopes}</p>}
            </fieldset>
          )}
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Creating key…' : 'Create key'}
          </Button>
        </form>
      )}
    </Dialog>
  );
}

function Permission({ group, label, value }: { group: string; label: string; value: string }) {
  return (
    <label className="flex min-h-8 w-20 items-center gap-2">
      <input
        type="checkbox"
        name="scopes"
        value={value}
        defaultChecked={USUAL.has(value)}
        aria-label={`${group}: ${label}`}
        className="size-4 accent-accent"
      />
      {label}
    </label>
  );
}

const OVERLAPS = [
  { hours: 24, label: 'For one more day', hint: 'Time to update your server.' },
  { hours: 168, label: 'For one more week', hint: 'For several servers.' },
  { hours: 0, label: 'Not at all', hint: 'If someone else may have seen it.' },
];

export function ReplaceKeyDialog({ apiKey, open, onOpenChange }: Props & { apiKey: ApiKeyRow }) {
  const [hours, setHours] = useState(24);
  const [made, setMade] = useState<NewApiKey | null>(null);
  const replace = useChange<NewApiKey>(
    () => ({ path: `/api-keys/${apiKey.id}/rotate`, body: { overlapHours: hours } }),
    setMade,
  );
  function change(next: boolean) {
    onOpenChange(next);
    if (!next) {
      setMade(null);
      replace.reset();
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={change}
      title={made ? 'Your new key' : `Replace ${apiKey.name}`}
      {...(!made && { description: 'You get a new key with the same name and permissions.' })}
    >
      {made ? (
        <KeyReady made={made} />
      ) : (
        <div className="grid gap-5">
          {replace.error && <Notice tone="danger">{replace.error.message}</Notice>}
          <fieldset className="grid gap-1">
            <legend className="mb-2 text-sm font-medium">Keep the old key working?</legend>
            {OVERLAPS.map((option) => (
              <label key={option.hours} className="flex items-start gap-3 py-1.5">
                <input
                  type="radio"
                  name="overlap"
                  checked={hours === option.hours}
                  onChange={() => setHours(option.hours)}
                  className="mt-1 size-4 accent-accent"
                />
                <span className="text-sm">
                  <span className="block font-medium">{option.label}</span>
                  <span className="text-muted">{option.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <Button disabled={replace.isPending} onClick={() => replace.mutate()}>
            {replace.isPending ? 'Replacing key…' : 'Replace key'}
          </Button>
        </div>
      )}
    </Dialog>
  );
}
