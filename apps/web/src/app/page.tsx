import Link from 'next/link';
import { DemoButton } from '@/components/demo-button';
import { CodeBlock } from '@/components/code-block';
import { Logo } from '@/components/logo';
import { ThemeSwitch } from '@/components/theme-switch';
import { buttonClass } from '@/components/ui';
import { API_URL } from '@/lib/site';
import { TestBench } from './test-bench';

const STEPS = [
  {
    title: 'Create an order on your server',
    text: 'You send the amount. The customer’s browser never gets to choose it.',
    code: `curl -X POST ${API_URL}/orders \\
  -H "Authorization: Bearer $SECRET_KEY" \\
  -H "Idempotency-Key: cart-1042" \\
  -H "Content-Type: application/json" \\
  -d '{"amount": 49900, "currency": "INR"}'`,
  },
  {
    title: 'Send the customer to the checkout page',
    text: 'Start a checkout for the order and open the link you get back.',
    code: `curl -X POST ${API_URL}/checkout/sessions \\
  -H "Authorization: Bearer $SECRET_KEY" \\
  -H "Idempotency-Key: cart-1042-pay" \\
  -H "Content-Type: application/json" \\
  -d '{"orderId": "ord_..."}'`,
  },
  {
    title: 'Check the result before you ship',
    text: 'Ask from your server. An order is paid only when its status says so.',
    code: `curl ${API_URL}/orders/ord_... \\
  -H "Authorization: Bearer $SECRET_KEY"`,
  },
];

const PROMISES = [
  [
    'One order, one charge',
    'Two tabs, a double click or a lost connection cannot charge twice. The database refuses it, not just the code.',
  ],
  [
    'Refunds stop at zero',
    'Each refund reserves its amount first, so refunds sent at the same moment cannot add up to more than was paid.',
  ],
  [
    'Books that balance',
    'Every payment is written twice, as a debit and a credit. Entries are permanent, and mistakes are fixed by adding, not editing.',
  ],
  [
    'Crashes get cleaned up',
    'If the server stops half-way through a payment, a worker asks the provider what happened and finishes the job.',
  ],
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-6xl px-5 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 py-5">
        <Logo />
        <nav aria-label="Main" className="flex items-center gap-2">
          <span className="hidden sm:block">
            <ThemeSwitch />
          </span>
          <Link href="/docs" className={buttonClass({ variant: 'ghost', size: 'small' })}>
            Docs
          </Link>
          <Link href="/login" className={buttonClass({ variant: 'ghost', size: 'small' })}>
            Log in
          </Link>
          <Link href="/register" className={buttonClass({ size: 'small' })}>
            Create account
          </Link>
        </nav>
      </header>

      <main>
        <section className="grid gap-10 py-12 sm:py-20">
          <div className="grid gap-5">
            <h1 className="max-w-3xl text-4xl leading-[1.05] font-extrabold tracking-tight text-balance sm:text-6xl">
              See what a payment does before you take a real one.
            </h1>
            <p className="max-w-2xl text-lg text-muted">
              ForgePay is a payment gateway that runs on pretend money. Build your checkout, break
              it on purpose, and follow every step it takes.
            </p>
            <DemoButton className="justify-self-start" />
          </div>
          <TestBench />
        </section>

        <section className="grid gap-8 border-t border-line py-14 sm:py-20">
          <h2 className="text-3xl font-bold tracking-tight">
            Three requests to a working checkout
          </h2>
          <ol className="grid gap-10">
            {STEPS.map(({ title, text, code }, index) => (
              <li key={title} className="grid gap-4 lg:grid-cols-[20rem_1fr] lg:gap-12">
                <div>
                  <h3 className="text-lg font-semibold">
                    {index + 1}. {title}
                  </h3>
                  <p className="mt-1 text-muted">{text}</p>
                </div>
                <CodeBlock label={`Example: ${title}`}>{code}</CodeBlock>
              </li>
            ))}
          </ol>
          <Link
            href="/docs"
            className={buttonClass({ variant: 'secondary', className: 'justify-self-start' })}
          >
            Read the documentation
          </Link>
        </section>

        <section className="grid gap-8 border-t border-line py-14 sm:py-20">
          <h2 className="text-3xl font-bold tracking-tight">What it will not let happen</h2>
          <dl className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
            {PROMISES.map(([title, text]) => (
              <div key={title}>
                <dt className="text-lg font-semibold">{title}</dt>
                <dd className="mt-1 max-w-prose text-muted">{text}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>

      <footer className="grid gap-4 border-t border-line py-10 text-sm text-muted sm:grid-cols-[auto_1fr] sm:gap-12">
        <Logo />
        <p className="max-w-prose">
          ForgePay is a portfolio project and a simulator. It cannot take real payments, and it has
          no PCI DSS certification or RBI approval.
        </p>
      </footer>
    </div>
  );
}
