'use client';

import type { MerchantSettings } from '@forgepay/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  Button,
  ErrorState,
  Field,
  FieldNote,
  inputClass,
  Notice,
  PageHeader,
  Skeleton,
} from '@/components/ui';
import { api, RequestError } from '@/lib/api';
import { readableOn } from '@/lib/brand';
import { useData, useMerchant } from '@/lib/session';

const DEFAULT_COLOR = '#4f46e5';

export default function SettingsPage() {
  const { merchant } = useMerchant();
  const { data, error, refetch } = useData<MerchantSettings>('');
  return (
    <>
      <PageHeader title="Settings" />
      {error && !data && <ErrorState message={error.message} onRetry={() => void refetch()} />}
      {!data && !error && (
        <div role="status" aria-label="Loading settings">
          <Skeleton className="h-80" />
        </div>
      )}
      {data && <SettingsForm key={merchant.id} settings={data} />}
    </>
  );
}

function SettingsForm({ settings }: { settings: MerchantSettings }) {
  const { me, apiBase } = useMerchant();
  const queryClient = useQueryClient();
  const [color, setColor] = useState(settings.brandColor ?? DEFAULT_COLOR);
  const { shared } = me.user;
  const canEdit = !shared && settings.role === 'OWNER' && settings.status === 'ACTIVE';

  const save = useMutation({
    mutationFn: (body: object) =>
      api<MerchantSettings>(apiBase, { method: 'PATCH', csrfToken: me.csrfToken, body }),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      toast.success('Settings saved');
    },
  });
  const fields = save.error instanceof RequestError ? save.error.fields : {};
  const originError = Object.entries(fields).find(([key]) => key.startsWith('returnOrigins'))?.[1];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save.mutate({
      name: String(form.get('name')),
      brandColor: color,
      returnOrigins: String(form.get('returnOrigins')).split(/\s+/).filter(Boolean),
    });
  }

  return (
    <form
      method="post"
      onSubmit={submit}
      noValidate
      className="grid max-w-2xl gap-6 rounded-lg border border-line bg-surface p-5 sm:p-6"
    >
      {!canEdit && (
        <p className="text-sm text-muted">
          {shared
            ? 'Many visitors share this demo, so its settings are fixed.'
            : 'Only an owner of an active business can change these.'}
        </p>
      )}
      {save.error && Object.keys(fields).length === 0 && (
        <Notice tone="danger">{save.error.message}</Notice>
      )}
      <Field
        name="name"
        label="Business name"
        hint="Customers see this at checkout."
        defaultValue={settings.name}
        disabled={!canEdit}
        error={fields.name}
      />
      <div className="grid gap-1.5">
        <label htmlFor="brandColor" className="text-sm font-medium">
          Checkout colour
        </label>
        <div className="flex flex-wrap items-center gap-4">
          <input
            id="brandColor"
            type="color"
            value={color}
            disabled={!canEdit}
            onChange={(event) => setColor(event.target.value)}
            className="h-11 w-16 cursor-pointer rounded-md border border-line bg-surface p-1 disabled:cursor-not-allowed"
          />
          <span
            style={{ background: color, color: readableOn(color) }}
            className="inline-flex min-h-11 items-center rounded-md px-5 text-sm font-semibold"
          >
            Pay ₹499.00
          </span>
        </div>
        <FieldNote
          id="brandColor-note"
          text="The text turns dark or light by itself, so it stays readable."
          isError={false}
        />
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="returnOrigins" className="text-sm font-medium">
          Websites customers may return to
        </label>
        <textarea
          id="returnOrigins"
          name="returnOrigins"
          rows={3}
          defaultValue={settings.returnOrigins.join('\n')}
          disabled={!canEdit}
          placeholder="https://shop.example"
          aria-invalid={Boolean(originError)}
          aria-describedby="returnOrigins-note"
          className={`${inputClass} py-2.5`}
        />
        <FieldNote
          id="returnOrigins-note"
          text={originError ?? 'One per line. Checkout refuses to send customers anywhere else.'}
          isError={Boolean(originError)}
        />
      </div>
      {canEdit && (
        <Button type="submit" disabled={save.isPending} className="justify-self-start">
          {save.isPending ? 'Saving…' : 'Save settings'}
        </Button>
      )}
    </form>
  );
}
