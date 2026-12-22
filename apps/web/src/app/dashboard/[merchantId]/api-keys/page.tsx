'use client';

import type { ApiKeyRow } from '@forgepay/contracts';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { CopyButton } from '@/components/copy-value';
import { StatusBadge } from '@/components/status';
import { Button, EmptyState, ErrorState, LoadingRows, PageHeader, TextLink } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { useMerchant, useMerchantData } from '@/lib/session';
import { useChange } from '@/lib/use-change';
import { NewKeyDialog, ReplaceKeyDialog } from './key-dialogs';

export default function ApiKeysPage() {
  const { merchant } = useMerchant();
  const { data: keys, error, refetch } = useMerchantData<ApiKeyRow[]>('/api-keys');
  const [creating, setCreating] = useState(false);
  const isOwner = merchant.role === 'OWNER';

  return (
    <>
      <PageHeader title="API keys">
        {isOwner && (
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" className="size-4" />
            New key
          </Button>
        )}
      </PageHeader>
      <p className="max-w-prose text-muted">
        A secret key lets your server act for {merchant.name}. A public key is safe in a web page
        and can only read your shop name, colour and payment methods.{' '}
        <TextLink href="/docs#keys">How keys work</TextLink>
      </p>
      <section
        aria-label="API keys"
        className="overflow-hidden rounded-lg border border-line bg-surface"
      >
        {!keys && !error && <LoadingRows label="Loading API keys" />}
        {!keys && error && <ErrorState message={error.message} onRetry={() => void refetch()} />}
        {keys?.length === 0 && (
          <EmptyState title="No API keys yet">
            {isOwner
              ? 'Create a secret key to use ForgePay from your own code.'
              : 'Only an owner can create keys.'}
          </EmptyState>
        )}
        {keys && keys.length > 0 && (
          <ul className="divide-y divide-line">
            {keys.map((key) => (
              <KeyRow key={key.id} apiKey={key} isOwner={isOwner} />
            ))}
          </ul>
        )}
      </section>
      <NewKeyDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

function KeyRow({ apiKey, isOwner }: { apiKey: ApiKeyRow; isOwner: boolean }) {
  const { id, name, kind, display, scopes, status, lastUsedAt, expiresAt } = apiKey;
  const [dialog, setDialog] = useState<'replace' | 'revoke' | null>(null);
  const works = status === 'ACTIVE';
  const revoke = useChange<ApiKeyRow>(
    () => ({ path: `/api-keys/${id}/revoke` }),
    () => {
      setDialog(null);
      toast.success(`${name} revoked`);
    },
  );

  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 py-4">
      <div className="grid min-w-0 flex-1 basis-72 gap-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold">{name}</span>
          <span className="text-sm text-muted">{kind === 'SECRET' ? 'Secret' : 'Public'}</span>
          <StatusBadge status={status} />
        </p>
        <code className="text-sm break-all">
          {display}
          {kind === 'SECRET' && '…'}
        </code>
        <p className="text-sm text-muted">
          {lastUsedAt ? `Last used ${formatDateTime(lastUsedAt)}` : 'Never used'}
          {works && expiresAt && `. Replaced, and stops working ${formatDateTime(expiresAt)}`}
        </p>
        {kind === 'SECRET' && <p className="text-sm text-muted">Allows {scopes.join(', ')}</p>}
      </div>
      {works && (
        <div className="flex flex-wrap gap-2">
          {kind === 'PUBLIC' && <CopyButton value={display} label={`Copy ${name}`} />}
          {isOwner && !expiresAt && (
            <Button
              variant="secondary"
              size="small"
              aria-label={`Replace ${name}`}
              onClick={() => setDialog('replace')}
            >
              Replace
            </Button>
          )}
          {isOwner && (
            <Button
              variant="ghost"
              size="small"
              aria-label={`Revoke ${name}`}
              onClick={() => setDialog('revoke')}
            >
              Revoke
            </Button>
          )}
        </div>
      )}
      <ReplaceKeyDialog
        apiKey={apiKey}
        open={dialog === 'replace'}
        onOpenChange={(open) => setDialog(open ? 'replace' : null)}
      />
      <ConfirmDialog
        open={dialog === 'revoke'}
        onOpenChange={(open) => setDialog(open ? 'revoke' : null)}
        title={`Revoke ${name}?`}
        description="It stops working at once and cannot be brought back. Anything still using it will fail."
        action="Revoke key"
        pending={revoke.isPending}
        error={revoke.error}
        onConfirm={() => revoke.mutate()}
      />
    </li>
  );
}
