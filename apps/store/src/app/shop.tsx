'use client';

import { openCheckout } from '@forgepay/sdk/browser';
import { useEffect, useState, type FormEvent } from 'react';
import { CATALOGUE, formatMoney, MOST_OF_ONE_ITEM } from '@/lib/catalogue';
import { ProductDrawing } from './drawings';
import { useBasket } from './use-basket';

export function Shop() {
  const { basket, setCount, empty } = useBasket();
  useEffect(() => {
    // Only a head start for a sleeping ForgePay, so nobody waits for the answer.
    fetch('/api/wake', { method: 'POST' }).catch(() => {});
  }, []);
  return (
    <div className="mt-12 grid grid-cols-1 items-start gap-10 lg:grid-cols-[1fr_22rem] lg:gap-12">
      <section
        aria-label="Things to buy"
        className="grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2"
      >
        {CATALOGUE.map(({ id, name, size, price, about }) => {
          const count = basket.counts[id] ?? 0;
          return (
            <article key={id} aria-label={name} className="grid grid-cols-1 content-start gap-3">
              <div className="aspect-[10/9] min-w-0 overflow-hidden border-b-4 border-ink bg-paper px-6 pt-4">
                <ProductDrawing id={id} />
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="text-xl font-extrabold tracking-tight">{name}</h2>
                <p className="font-bold tabular-nums">{formatMoney(price)}</p>
              </div>
              <p className="-mt-2 text-steel">
                {size}. {about}
              </p>
              {count === 0 ? (
                <button
                  type="button"
                  aria-label={`Add ${name} to the basket`}
                  onClick={() => setCount(id, 1)}
                  className="min-h-11 justify-self-start rounded-sm border-2 border-ink px-5 font-bold hover:bg-ink hover:text-white"
                >
                  Add to basket
                </button>
              ) : (
                <div className="flex items-center gap-5">
                  <Stepper name={name} count={count} onChange={(next) => setCount(id, next)} />
                  <a
                    href="#basket"
                    className="font-bold underline decoration-2 underline-offset-4 lg:hidden"
                  >
                    Go to basket
                  </a>
                </div>
              )}
            </article>
          );
        })}
      </section>
      <BasketTicket basket={basket} onDone={empty} />
    </div>
  );
}

type StepperProps = { name: string; count: number; onChange: (count: number) => void };

function Stepper({ name, count, onChange }: StepperProps) {
  const button =
    'grid size-11 place-items-center text-xl font-bold hover:bg-ink hover:text-white disabled:opacity-40';
  return (
    <div className="inline-flex items-center justify-self-start rounded-sm border-2 border-ink">
      <button
        type="button"
        className={button}
        aria-label={`One ${name} fewer`}
        onClick={() => onChange(count - 1)}
      >
        −
      </button>
      <span className="w-10 text-center font-bold tabular-nums" aria-live="polite">
        {count}
      </span>
      <button
        type="button"
        className={button}
        aria-label={`One ${name} more`}
        disabled={count >= MOST_OF_ONE_ITEM}
        onClick={() => onChange(count + 1)}
      >
        +
      </button>
    </div>
  );
}

type TicketProps = { basket: ReturnType<typeof useBasket>['basket']; onDone: () => void };

function BasketTicket({ basket, onDone }: TicketProps) {
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [problem, setProblem] = useState<{ message: string; fields: Record<string, string> }>();
  const lines = CATALOGUE.flatMap((product) => {
    const count = basket.counts[product.id];
    return count ? [{ ...product, count }] : [];
  });
  const total = lines.reduce((sum, { price, count }) => sum + price * count, 0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setProblem(undefined);
    const patience = setTimeout(() => setSlow(true), 5_000);
    try {
      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Only what and how many. The shop's server decides what it costs.
        body: JSON.stringify({
          cartKey: basket.key,
          items: lines.map(({ id, count }) => ({ id, quantity: count })),
          name: form.get('name'),
          email: form.get('email'),
        }),
      });
      const answer = await response.json();
      if (response.ok) {
        openCheckout(answer.url);
        onDone();
        return; // stay busy while the browser leaves
      }
      setProblem(answer);
    } catch {
      setProblem({ message: 'We could not reach the shop. Please try again.', fields: {} });
    }
    clearTimeout(patience);
    setSlow(false);
    setBusy(false);
  }

  return (
    <section
      id="basket"
      aria-label="Your basket"
      className="scroll-mt-4 bg-paper lg:sticky lg:top-6"
    >
      <div className="grid gap-4 p-6">
        <h2 className="wide text-xl font-extrabold tracking-tight">Your basket</h2>
        {lines.length === 0 ? (
          <p className="text-steel">{busy ? 'Opening the payment page…' : 'Nothing here yet.'}</p>
        ) : (
          <ul className="grid gap-2">
            {lines.map(({ id, name, price, count }) => (
              <li key={id} className="flex justify-between gap-4">
                <span>
                  {count} × {name}
                </span>
                <span className="tabular-nums">{formatMoney(price * count)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {lines.length > 0 && (
        <form method="post" onSubmit={submit} noValidate className="ticket-tear grid gap-4 p-6">
          <p className="flex items-baseline justify-between gap-4">
            <span className="font-bold">Total</span>
            <span className="text-2xl font-extrabold tabular-nums">{formatMoney(total)}</span>
          </p>
          <TextField
            name="name"
            label="Your name"
            defaultValue="Meera Nair"
            error={problem?.fields.name}
          />
          <TextField
            name="email"
            type="email"
            label="Email"
            defaultValue="meera@example.test"
            error={problem?.fields.email}
          />
          <p className="text-sm text-steel">
            Keep this invented shopper, or invent your own. Other visitors of the demo can see it.
          </p>
          {problem && Object.keys(problem.fields).length === 0 && (
            <p role="alert" className="text-stop">
              {problem.message}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="min-h-12 rounded-sm bg-carriage px-5 text-lg font-bold text-white hover:bg-ink disabled:opacity-70"
          >
            {busy ? 'Opening the payment page…' : `Pay ${formatMoney(total)}`}
          </button>
          {slow && (
            <p role="status" className="text-sm">
              ForgePay runs on a free server that sleeps when nobody visits. It is waking up, which
              can take a minute.
            </p>
          )}
          <p className="text-sm text-steel">You pay on ForgePay’s test page, with pretend money.</p>
        </form>
      )}
    </section>
  );
}

type FieldProps = {
  name: string;
  label: string;
  defaultValue: string;
  type?: string;
  error?: string | undefined;
};

function TextField({ name, label, defaultValue, type = 'text', error }: FieldProps) {
  return (
    <div className="grid gap-1">
      <label htmlFor={name} className="text-sm font-bold">
        {label}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        defaultValue={defaultValue}
        autoComplete="off" // so that the browser does not suggest real details
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${name}-error` : undefined}
        className="min-h-11 w-full min-w-0 rounded-sm border-2 border-steel bg-white px-3 aria-invalid:border-stop"
      />
      {error && (
        <p id={`${name}-error`} className="text-sm text-stop">
          {error}
        </p>
      )}
    </div>
  );
}
