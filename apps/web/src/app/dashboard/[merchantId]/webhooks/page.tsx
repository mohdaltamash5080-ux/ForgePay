'use client';

import type { WebhookBody } from '@forgepay/contracts';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { StatusBadge } from '@/components/status';
import { Button, EmptyState, PageHeader, TextLink } from '@/components/ui';
import { useMerchant } from '@/lib/session';
import { usePages } from '@/lib/use-pages';
import { ListPanel } from '@/components/list-panel';
import { WebhookDialog } from './webhook-form';

export default function WebhooksPage() {
  const { merchant, home } = useMerchant();
  const pages = usePages<WebhookBody>('/webhooks');
  const [creating, setCreating] = useState(false);
  const isOwner = merchant.role === 'OWNER';

  return (
    <>
      <PageHeader title="Webhooks">
        {isOwner && (
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" className="size-4" />
            New webhook
          </Button>
        )}
      </PageHeader>
      <p className="max-w-prose text-muted">
        ForgePay calls your server when something happens to a payment, so you do not have to keep
        asking. <TextLink href="/docs#webhooks">How to receive webhooks</TextLink>
      </p>
      <ListPanel
        pages={pages}
        name="webhooks"
        empty={
          <EmptyState title="No webhooks yet">
            {isOwner
              ? 'Create one to hear about payments. You can try it without a server.'
              : 'Only an owner can create webhooks.'}
          </EmptyState>
        }
      >
        {(items) => (
          <ul className="divide-y divide-line">
            {items.map(({ id, url, events, enabled, disabledReason }) => (
              <li
                key={id}
                className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4 hover:bg-line/30"
              >
                <div className="min-w-0 flex-1 basis-72">
                  <Link
                    href={`${home}/webhooks/${id}`}
                    className="block font-medium break-all after:absolute after:inset-0"
                  >
                    {url}
                  </Link>
                  <p className="text-sm text-muted">{events.join(', ')}</p>
                  {disabledReason === 'FAILING' && (
                    <p className="text-sm">Switched off by ForgePay, because nothing arrived</p>
                  )}
                </div>
                <StatusBadge status={enabled ? 'ACTIVE' : 'DISABLED'} />
              </li>
            ))}
          </ul>
        )}
      </ListPanel>
      <WebhookDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
