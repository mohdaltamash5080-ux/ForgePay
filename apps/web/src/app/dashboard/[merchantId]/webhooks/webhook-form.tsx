'use client';

import type { NewWebhookBody, WebhookBody } from '@forgepay/contracts';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { OneTimeSecret } from '@/components/copy-value';
import { Dialog } from '@/components/dialog';
import { Button, Field, Notice } from '@/components/ui';
import { RequestError } from '@/lib/api';
import { useChange } from '@/lib/use-change';

const EVENTS = [
  { name: 'payment.created', hint: 'A customer pressed Pay' },
  { name: 'payment.authorised', hint: 'The bank approved it' },
  { name: 'payment.succeeded', hint: 'The money is captured' },
  { name: 'payment.failed', hint: 'The bank said no' },
  { name: 'payment.expired', hint: 'Not finished in time' },
  { name: 'payment.cancelled', hint: 'The customer stopped it' },
  { name: 'refund.created', hint: 'A refund was started' },
  { name: 'refund.succeeded', hint: 'The money went back' },
  { name: 'refund.failed', hint: 'The refund was refused' },
];
const USUAL = ['payment.succeeded', 'payment.failed', 'refund.succeeded'];

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Leave out to create a new webhook. */
  webhook?: WebhookBody;
};

export function WebhookDialog({ open, onOpenChange, webhook }: Props) {
  const [secret, setSecret] = useState<string | null>(null);
  function change(next: boolean) {
    onOpenChange(next);
    if (!next) setSecret(null);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={change}
      title={secret ? 'Your signing secret' : webhook ? 'Edit webhook' : 'New webhook'}
      {...(secret && {
        description: 'Your server uses it to check that a message really came from ForgePay.',
      })}
    >
      {secret ? (
        <OneTimeSecret name="signing secret" value={secret} />
      ) : (
        <WebhookForm
          webhook={webhook}
          onSaved={(saved) => {
            if ('secret' in saved) setSecret(saved.secret);
            else {
              toast.success('Webhook saved');
              onOpenChange(false);
            }
          }}
        />
      )}
    </Dialog>
  );
}

type FormProps = {
  webhook: WebhookBody | undefined;
  onSaved: (saved: WebhookBody | NewWebhookBody) => void;
};

function WebhookForm({ webhook, onSaved }: FormProps) {
  const save = useChange<WebhookBody | NewWebhookBody, object>(
    (body) =>
      webhook
        ? { path: `/webhooks/${webhook.id}`, method: 'PATCH', body }
        : { path: '/webhooks', body },
    onSaved,
  );
  const fields = save.error instanceof RequestError ? save.error.fields : {};
  const urlRefused =
    save.error instanceof RequestError && save.error.code === 'WEBHOOK_URL_NOT_ALLOWED'
      ? save.error.message
      : undefined;
  const chosen = webhook?.events ?? USUAL;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save.mutate({ url: String(form.get('url')).trim(), events: form.getAll('events') });
  }

  return (
    <form method="post" onSubmit={submit} noValidate className="grid gap-5">
      {save.error && !urlRefused && Object.keys(fields).length === 0 && (
        <Notice tone="danger">{save.error.message}</Notice>
      )}
      <Field
        name="url"
        type="url"
        label="Send events to"
        placeholder="https://shop.example/webhooks"
        defaultValue={webhook?.url}
        hint="No server yet? Try https://sandbox.forgepay.test/ok, or end it with /fail, /recover or /timeout to see what goes wrong."
        error={fields.url ?? urlRefused}
      />
      <fieldset className="grid gap-1">
        <legend className="mb-2 text-sm font-medium">Events to send</legend>
        {EVENTS.map(({ name, hint }) => (
          <label key={name} className="flex min-h-8 items-center gap-3 text-sm">
            <input
              type="checkbox"
              name="events"
              value={name}
              defaultChecked={chosen.includes(name)}
              className="size-4 accent-accent"
            />
            <span>
              {name} <span className="block text-muted sm:inline">{hint}</span>
            </span>
          </label>
        ))}
        {fields.events && <p className="text-sm text-danger">{fields.events}</p>}
      </fieldset>
      <Button type="submit" disabled={save.isPending}>
        {save.isPending ? 'Saving…' : webhook ? 'Save webhook' : 'Create webhook'}
      </Button>
    </form>
  );
}
