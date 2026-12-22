'use client';

import { useState } from 'react';
import { PaymentTrack, type TrackStep } from '@/components/status';
import { cn } from '@/components/ui';

type Example = {
  name: string;
  hint: string;
  steps: TrackStep[];
  result: string;
  ledger: { account: string; debit?: string; credit?: string }[];
  events: string[];
};

const CAPTURE = [
  { account: 'Held by the provider', debit: '₹499.00' },
  { account: 'Owed to the merchant', credit: '₹499.00' },
];
const PAID_EVENTS = ['payment.created', 'payment.authorised', 'payment.succeeded'];

// These describe what the sandbox really does with each test option.
const EXAMPLES: Example[] = [
  {
    name: 'Test card A',
    hint: 'Pays at once',
    steps: [
      { status: 'ORDER_CREATED' },
      { status: 'PENDING' },
      { status: 'AUTHORISED' },
      { status: 'CAPTURED' },
    ],
    result: 'The order is paid. Pressing Pay twice, or in two tabs, still charges once.',
    ledger: CAPTURE,
    events: PAID_EVENTS,
  },
  {
    name: 'Test card B',
    hint: 'Gets declined',
    steps: [
      { status: 'ORDER_CREATED' },
      { status: 'PENDING' },
      { status: 'FAILED', note: 'Card declined' },
    ],
    result: 'No money moves, so nothing reaches the ledger. The customer can try another way.',
    ledger: [],
    events: ['payment.created', 'payment.failed'],
  },
  {
    name: 'timeout@sandbox',
    hint: 'Never answers',
    steps: [
      { status: 'ORDER_CREATED' },
      { status: 'PENDING', note: 'For 15 minutes' },
      { status: 'EXPIRED' },
    ],
    result: 'A silent provider might still have taken the money, so ForgePay cancels there first.',
    ledger: [],
    events: ['payment.created', 'payment.expired'],
  },
  {
    name: 'A part refund',
    hint: 'Returns ₹99',
    steps: [
      { status: 'ORDER_CREATED' },
      { status: 'PENDING' },
      { status: 'AUTHORISED' },
      { status: 'CAPTURED' },
      { status: 'PARTIALLY_REFUNDED' },
    ],
    result: 'The original entry is never edited. A refund adds a new, opposite pair.',
    ledger: [
      ...CAPTURE,
      { account: 'Owed to the merchant', debit: '₹99.00' },
      { account: 'Held by the provider', credit: '₹99.00' },
    ],
    events: [...PAID_EVENTS, 'refund.created', 'refund.succeeded'],
  },
];

/** Lets a visitor pick a test payment and see everything it leaves behind. */
export function TestBench() {
  const [selected, setSelected] = useState(0);
  const example = EXAMPLES[selected]!;
  return (
    <div className="grid gap-5">
      <div
        role="group"
        aria-label="Choose a test payment"
        className="grid grid-cols-2 gap-1.5 md:grid-cols-4"
      >
        {EXAMPLES.map(({ name, hint }, index) => (
          <button
            key={name}
            type="button"
            aria-pressed={index === selected}
            onClick={() => setSelected(index)}
            className={cn(
              'rounded-md border border-line bg-surface px-4 py-3 text-left hover:border-muted',
              index === selected && 'border-ink bg-ink text-page hover:border-ink',
            )}
          >
            <span className="block text-sm font-semibold">{name}</span>
            <span className={cn('block text-sm', index === selected ? 'opacity-80' : 'text-muted')}>
              {hint}
            </span>
          </button>
        ))}
      </div>
      <div aria-live="polite" className="grid gap-6">
        <PaymentTrack steps={example.steps} />
        <div className="grid gap-x-12 gap-y-6 md:grid-cols-[1.4fr_1fr] md:items-start">
          <div className="md:min-h-52">
            <p className="mb-3 max-w-prose">{example.result}</p>
            {example.ledger.length > 0 && (
              <table className="w-full text-sm tabular-nums">
                <caption className="sr-only">Ledger entries</caption>
                <thead className="border-b border-ink text-left">
                  <tr>
                    <th className="py-1.5 font-semibold">Ledger</th>
                    <th className="py-1.5 text-right font-semibold">Debit</th>
                    <th className="py-1.5 text-right font-semibold">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {example.ledger.map(({ account, debit, credit }, index) => (
                    <tr key={index}>
                      <td className="py-1.5">{account}</td>
                      <td className="py-1.5 text-right">{debit}</td>
                      <td className="py-1.5 text-right">{credit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="text-sm">
            <p className="mb-2 font-semibold">Events recorded</p>
            <ul className="grid gap-1">
              {example.events.map((event) => (
                <li key={event}>
                  <code>{event}</code>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
