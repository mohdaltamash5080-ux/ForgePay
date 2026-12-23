'use client';

import type { AdminRiskFlagRow, RiskRule } from '@forgepay/contracts';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Dialog } from '@/components/dialog';
import { ListPanel } from '@/components/list-panel';
import { StatusBadge } from '@/components/status';
import { Button, EmptyState, Field, FilterSelect, Notice, PageHeader } from '@/components/ui';
import { RequestError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useChange } from '@/lib/use-change';
import { toQuery, useFilters } from '@/lib/use-filters';
import { usePages } from '@/lib/use-pages';

const RULES: Record<RiskRule, { name: string; why: string }> = {
  MANY_FAILURES: {
    name: 'Many failed payments',
    why: 'Someone may be trying stolen cards one after another.',
  },
  LARGE_PAYMENT: { name: 'Unusually large payment', why: 'It may be a mistake, or fraud.' },
  MANY_REFUNDS: {
    name: 'Many refunds in a day',
    why: 'Someone else may be using the login, or the business may be in trouble.',
  },
};

export default function RiskPage() {
  const { get, setFilters } = useFilters();
  const status = get('status');
  const pages = usePages<AdminRiskFlagRow>(`/risk-flags${toQuery({ status })}`);
  const [reviewing, setReviewing] = useState<AdminRiskFlagRow | null>(null);
  return (
    <>
      <PageHeader title="Risk flags">
        <FilterSelect
          label="Status"
          value={status}
          onChange={(event) => setFilters({ status: event.target.value })}
        >
          <option value="">Any status</option>
          <option value="OPEN">Open</option>
          <option value="CLEARED">Nothing wrong</option>
          <option value="CONFIRMED">Real problem</option>
        </FilterSelect>
      </PageHeader>
      <p className="max-w-prose text-muted">
        ForgePay looks for unusual patterns every minute. A flag blocks nothing. It asks a person to
        look.
      </p>
      <ListPanel
        pages={pages}
        name="risk flags"
        empty={
          <EmptyState title={status ? 'No flags with this status' : 'Nothing unusual so far'} />
        }
      >
        {(items) => (
          <ul className="divide-y divide-line">
            {items.map((flag) => (
              <li
                key={flag.id}
                className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 py-4"
              >
                <div className="grid min-w-0 flex-1 basis-72 gap-1 text-sm">
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-base font-semibold">{RULES[flag.rule].name}</span>
                    <StatusBadge status={flag.status} />
                  </p>
                  <p>
                    {flag.detail}, at{' '}
                    <Link
                      href={`/admin/merchants/${flag.merchant.id}`}
                      className="font-medium text-accent underline underline-offset-4"
                    >
                      {flag.merchant.name}
                    </Link>
                    . {flag.status === 'OPEN' && RULES[flag.rule].why}
                  </p>
                  {flag.note && <p>Decision: {flag.note}</p>}
                  <p className="text-muted">
                    {formatDateTime(flag.createdAt)}
                    {flag.paymentId && (
                      <>
                        . Payment <span className="break-all">{flag.paymentId}</span>
                      </>
                    )}
                  </p>
                </div>
                {flag.status === 'OPEN' && (
                  <Button
                    variant="secondary"
                    size="small"
                    aria-label={`Review: ${RULES[flag.rule].name}, ${flag.merchant.name}`}
                    onClick={() => setReviewing(flag)}
                  >
                    Review
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </ListPanel>
      <Review flag={reviewing} onClose={() => setReviewing(null)} />
    </>
  );
}

function Review({ flag, onClose }: { flag: AdminRiskFlagRow | null; onClose: () => void }) {
  const decide = useChange<unknown, object>(
    (body) => ({ path: `/risk-flags/${flag!.id}/resolve`, body }),
    () => {
      onClose();
      toast.success('Decision saved');
    },
  );
  const fields = decide.error instanceof RequestError ? decide.error.fields : {};
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { submitter } = event.nativeEvent as SubmitEvent;
    const note = String(new FormData(event.currentTarget).get('note'));
    decide.mutate({ outcome: (submitter as HTMLButtonElement).value, note });
  }
  return (
    <Dialog
      open={flag !== null}
      onOpenChange={(open) => {
        if (open) return;
        decide.reset();
        onClose();
      }}
      title="What did you find?"
      description="This only records your decision. To stop a business, suspend it on its own page."
    >
      <form method="post" onSubmit={submit} noValidate className="grid gap-4">
        {decide.error && !fields.note && <Notice tone="danger">{decide.error.message}</Notice>}
        <Field name="note" label="Your note" maxLength={300} error={fields.note} />
        <div className="grid gap-2 sm:grid-cols-2">
          <Button type="submit" value="CLEARED" variant="secondary" disabled={decide.isPending}>
            Nothing wrong
          </Button>
          <Button type="submit" value="CONFIRMED" variant="danger" disabled={decide.isPending}>
            Real problem
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
