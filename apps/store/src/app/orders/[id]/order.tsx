'use client';

import { openCheckout } from '@forgepay/sdk/browser';
import { useEffect, useState } from 'react';
import { formatMoney } from '@/lib/catalogue';
import type { PurchaseView } from '@/lib/store';

const REFRESH_MS = 3_000;

/** Reads the order, and again every few seconds while the page is in view. */
function useOrder(id: string) {
  const [order, setOrder] = useState<PurchaseView>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      if (!document.hidden) {
        try {
          const response = await fetch(`/api/orders/${encodeURIComponent(id)}`);
          const answer = await response.json();
          if (stopped) return;
          if (response.ok) setOrder(answer);
          setProblem(response.ok ? undefined : answer.message);
          if (response.status === 404) return;
        } catch {
          if (stopped) return;
          setProblem('We could not reach the shop. Trying again…');
        }
      }
      if (!stopped) timer = setTimeout(refresh, REFRESH_MS);
    }
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id]);
  return { order, problem };
}

const HEADINGS = {
  WAITING: 'Waiting for your payment',
  PAID: 'Paid and packed',
  REFUNDED: 'Refunded in full',
};

export function OrderPage({ id, forgepayUrl }: { id: string; forgepayUrl: string }) {
  const { order, problem } = useOrder(id);
  if (!order) {
    return (
      <div className="py-16">
        <h1 className="wide text-3xl font-black">
          {problem ? 'We cannot show this order' : 'Finding your order…'}
        </h1>
        {problem && <p className="mt-2 text-steel">{problem}</p>}
      </div>
    );
  }
  const { status, name, parcel, amount, refunded, lines, diary } = order;
  return (
    <>
      <header className="mt-8 grid gap-2" aria-live="polite">
        <h1 className="wide text-4xl leading-none font-black tracking-tight sm:text-5xl">
          {HEADINGS[status]}
        </h1>
        <p className="text-lg text-steel">
          {status === 'WAITING' && 'You have not been charged. This page updates by itself.'}
          {status === 'PAID' && `Thank you, ${name}. Your pretend parcel is ${parcel}.`}
          {status === 'REFUNDED' && `${formatMoney(refunded)} went back to you.`}
        </p>
      </header>
      {problem && (
        <p role="alert" className="mt-4 text-stop">
          {problem}
        </p>
      )}
      <Line stop={status === 'WAITING' ? 1 : 3} />
      <div className="mt-12 grid grid-cols-1 items-start gap-10 md:grid-cols-[1fr_1.2fr]">
        <section aria-label="What you bought" className="bg-paper">
          <ul className="grid gap-2 p-6">
            {lines.map(({ name, size, price, quantity }) => (
              <li key={name} className="flex justify-between gap-4">
                <span>
                  {quantity} × {name}, {size}
                </span>
                <span className="tabular-nums">{formatMoney(price * quantity)}</span>
              </li>
            ))}
          </ul>
          <div className="ticket-tear grid gap-2 p-6">
            <p className="flex justify-between gap-4 text-lg font-extrabold">
              <span>Total</span>
              <span className="tabular-nums">{formatMoney(amount)}</span>
            </p>
            {refunded > 0 && (
              <p className="flex justify-between gap-4">
                <span>Refunded</span>
                <span className="tabular-nums">{formatMoney(refunded)}</span>
              </p>
            )}
            {status === 'WAITING' && <PayAgain id={id} amount={amount} />}
          </div>
        </section>
        <section aria-label="Behind the scenes" className="grid gap-4">
          <h2 className="wide text-xl font-extrabold tracking-tight">Behind the scenes</h2>
          <p className="text-steel">
            The shop’s own diary for this order. Every line was written when it happened.
          </p>
          <ol className="grid">
            {diary.map(({ who, what, at }, index) => (
              <li key={index} className="grid gap-0.5 border-t border-rail py-3">
                <span className="flex justify-between gap-4 text-sm">
                  <span className={who === 'Shop' ? 'font-bold' : 'font-bold text-carriage'}>
                    {who}
                  </span>
                  <time dateTime={at} className="text-steel tabular-nums">
                    {new Date(at).toLocaleTimeString('en-GB')}
                  </time>
                </span>
                <span className="break-words">{what}</span>
              </li>
            ))}
          </ol>
          {status !== 'WAITING' && (
            <p className="border-t-2 border-ink pt-4">
              Now see it from the shop’s side:{' '}
              <a href={forgepayUrl} className="font-bold underline decoration-2 underline-offset-4">
                open ForgePay
              </a>
              , explore the demo shop and find this payment under Transactions. If you refund it
              there, this page finds out.
            </p>
          )}
        </section>
      </div>
    </>
  );
}

/** A little railway line with the stops an order makes. */
function Line({ stop }: { stop: number }) {
  const stops = ['Ordered', 'Paid', 'Packed'];
  return (
    <ol className="mt-10 flex" aria-label="Progress">
      {stops.map((name, index) => {
        const reached = index < stop;
        return (
          <li key={name} className="relative grid flex-1 gap-2 last:flex-none">
            {index < stops.length - 1 && (
              <span
                aria-hidden="true"
                className={`absolute top-2.5 left-0 h-1 w-full ${index + 1 < stop ? 'bg-carriage' : 'bg-rail'}`}
              />
            )}
            <span
              aria-hidden="true"
              className={`relative size-6 rounded-full border-4 ${reached ? 'border-carriage bg-board' : 'border-rail bg-platform'}`}
            />
            <span className={reached ? 'font-bold' : 'text-steel'}>
              {name}
              <span className="sr-only">{reached ? ', done' : ', not yet'}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function PayAgain({ id, amount }: { id: string; amount: number }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  async function pay() {
    setBusy(true);
    setProblem(undefined);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(id)}/pay`, { method: 'POST' });
      const answer = await response.json();
      if (response.ok) return openCheckout(answer.url);
      setProblem(answer.message);
    } catch {
      setProblem('We could not reach the shop. Please try again.');
    }
    setBusy(false);
  }
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={pay}
        className="mt-2 min-h-12 rounded-sm bg-carriage px-5 text-lg font-bold text-white hover:bg-ink disabled:opacity-70"
      >
        {busy ? 'Opening the payment page…' : `Pay ${formatMoney(amount)}`}
      </button>
      {problem && (
        <p role="alert" className="text-stop">
          {problem}
        </p>
      )}
    </>
  );
}
