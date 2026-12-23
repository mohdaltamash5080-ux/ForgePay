import { PUBLIC_ERRORS } from '@forgepay/contracts/openapi';
import Link from 'next/link';
import { CodeBlock } from '@/components/code-block';
import { TextLink } from '@/components/ui';
import { Code, DocsPage, DocsTable, Section } from './docs-page';
import * as examples from './examples';

const SECTIONS: [string, string][] = [
  ['quickstart', 'Take a payment'],
  ['sdk', 'JavaScript library'],
  ['keys', 'API keys'],
  ['retries', 'Retry safely'],
  ['webhooks', 'Webhooks'],
  ['testing', 'Test every outcome'],
  ['refunds', 'Refunds'],
  ['payment-links', 'Payment links'],
  ['errors', 'Errors'],
  ['limits', 'Limits'],
];

export default function GuidePage() {
  return (
    <DocsPage
      title="ForgePay guide"
      intro="Everything runs on pretend money, so you can try all of it safely."
      sections={SECTIONS}
    >
      <Section id="quickstart" title="Take a payment">
        <p>
          You need a secret key with permission to change orders. Make one on the API keys page of
          your{' '}
          <Link href="/dashboard" className="font-medium text-accent underline underline-offset-4">
            dashboard
          </Link>{' '}
          and keep it on your server.
        </p>
        <h3 className="mt-2 font-semibold">1. Create an order</h3>
        <p>
          Amounts are whole numbers in the smallest unit, so <Code>49900</Code> is ₹499.00. Work the
          amount out on your server. Never take it from the browser.
        </p>
        <CodeBlock label="Create an order">{examples.CREATE_ORDER}</CodeBlock>
        <h3 className="mt-2 font-semibold">2. Send the customer to the checkout</h3>
        <p>
          Redirect the customer to the <Code>url</Code> in the answer. It works for 30 minutes. To
          bring them back afterwards, add <Code>successUrl</Code> and <Code>cancelUrl</Code>. Their
          website must be listed in Settings.
        </p>
        <CodeBlock label="Start a checkout">{examples.CREATE_CHECKOUT}</CodeBlock>
        <h3 className="mt-2 font-semibold">3. Check that it is paid</h3>
        <p>
          Coming back to your site proves nothing, because anyone can type that address. Ship only
          when a <TextLink href="#webhooks">webhook</TextLink> says so, or when the order’s status
          is <Code>PAID</Code>.
        </p>
        <CodeBlock label="Read an order">{examples.READ_ORDER}</CodeBlock>
      </Section>

      <Section id="sdk" title="JavaScript library">
        <p>
          The library does the same with less code. It retries lost connections safely, checks
          webhook signatures and has types for TypeScript. It needs Node.js 20 or newer. It is not
          on npm, so install it from this website:
        </p>
        <CodeBlock label="Install the library">{examples.INSTALL}</CodeBlock>
        <h3 className="mt-2 font-semibold">Take a payment</h3>
        <CodeBlock label="Take a payment with the library">{examples.SDK_PAY}</CodeBlock>
        <h3 className="mt-2 font-semibold">Receive webhooks</h3>
        <CodeBlock label="Receive webhooks with the library">{examples.SDK_WEBHOOK}</CodeBlock>
        <p>
          For web pages there is <Code>@forgepay/sdk/browser</Code>, which works with a public key.
          The main library refuses to run in a browser, because it needs your secret key. A complete
          shop that uses both is in the{' '}
          <TextLink href="https://github.com/mohdaltamash5080-ux/ForgePay/tree/main/apps/store">
            apps/store
          </TextLink>{' '}
          folder of the source code.
        </p>
      </Section>

      <Section id="keys" title="API keys">
        <DocsTable
          label="Kinds of API key"
          head={['Key', 'Where it lives', 'What it can do']}
          rows={[
            [
              <Code key="k">fp_test_sk_…</Code>,
              'Only on your server',
              'Whatever permissions you gave it',
            ],
            [
              <Code key="k">fp_test_pk_…</Code>,
              'Anywhere, also in a web page',
              'Read your shop name, colour and payment methods',
            ],
          ]}
        />
        <p>
          Send the key as <Code>Authorization: Bearer fp_test_sk_…</Code>. A secret key is shown
          once, because ForgePay keeps only a fingerprint of it. If you lose it, replace it: the old
          key can keep working for a day or a week while you update your server.
        </p>
        <p>Give each key only the permissions it needs. Live keys do not exist yet.</p>
      </Section>

      <Section id="retries" title="Retry safely">
        <p>
          When a connection breaks, you cannot know whether your request arrived. So every POST
          needs an <Code>Idempotency-Key</Code>: any text that is unique to that request, such as
          your own order number.
        </p>
        <ul>
          <li>
            Send the same request with the same key, and you get the first answer again. Nothing
            happens twice. The answer then has the header <Code>Idempotent-Replayed: true</Code>.
          </li>
          <li>Send a different request with the same key, and it is refused.</li>
          <li>Keys are remembered for 24 hours.</li>
        </ul>
      </Section>

      <Section id="webhooks" title="Webhooks">
        <p>
          A webhook is a message from ForgePay to your server, sent when something happens. Create
          one on the Webhooks page or through the API, and save its signing secret on your server.
        </p>
        <CodeBlock label="A webhook message">{examples.EVENT}</CodeBlock>
        <h3 className="mt-2 font-semibold">Check who sent it</h3>
        <p>
          Anyone can send a message to your server. Ours carry a <Code>ForgePay-Signature</Code>{' '}
          header that only the holder of your secret can produce. It covers the time as well, so an
          old message cannot be replayed later.
        </p>
        <CodeBlock label="Check a signature in Node.js">{examples.RECEIVER}</CodeBlock>
        <p>
          Check the body exactly as it arrived, before anything turns it into an object. With
          Express, that means <Code>express.raw</Code>:
        </p>
        <CodeBlock label="Receive webhooks with Express">{examples.EXPRESS}</CodeBlock>
        <h3 className="mt-2 font-semibold">What to expect</h3>
        <ul>
          <li>
            Answer with a 2xx status within 10 seconds. Do slow work afterwards. Redirects are not
            followed.
          </li>
          <li>
            After any other answer we try again, up to 8 times over about 15 hours, waiting longer
            each time. Then we give up, and you can send it again from the dashboard. If nothing
            arrives for 5 days, we switch the webhook off.
          </li>
          <li>
            The same event can arrive twice, and events can arrive in a different order. Use the
            event’s <Code>id</Code> to skip repeats.
          </li>
          <li>The address must start with https and be reachable from the internet.</li>
        </ul>
      </Section>

      <Section id="testing" title="Test every outcome">
        <p>
          The checkout offers pretend ways to pay, each with a fixed result. There is nowhere to
          type a card number, on purpose.
        </p>
        <DocsTable
          label="Test ways to pay"
          head={['Choose this at the checkout', 'What happens']}
          rows={[
            ['Test UPI: success@sandbox, Test card A, Sandbox Bank', 'Succeeds at once'],
            ['Test card B', 'Declined'],
            ['Test card C', 'Not enough money'],
            ['Unlucky Bank', 'Rejected by the bank'],
            ['Test UPI: slow@sandbox', 'Pending for 20 seconds, then succeeds'],
            ['Test UPI: timeout@sandbox', 'Never answers, and expires after 15 minutes'],
            ['Test card D', 'Succeeds, but every refund fails'],
          ]}
        />
        <p>
          Webhooks have practice addresses too. ForgePay answers these itself, so you need no
          server:
        </p>
        <DocsTable
          label="Practice webhook addresses"
          head={['Webhook address', 'What happens']}
          rows={[
            [<Code key="u">https://sandbox.forgepay.test/ok</Code>, 'Always works'],
            [<Code key="u">https://sandbox.forgepay.test/fail</Code>, 'Always fails'],
            [
              <Code key="u">https://sandbox.forgepay.test/recover</Code>,
              'Fails twice, then works, after about a minute',
            ],
            [<Code key="u">https://sandbox.forgepay.test/timeout</Code>, 'Never answers'],
          ]}
        />
      </Section>

      <Section id="refunds" title="Refunds">
        <p>
          Refund all of a payment by leaving out <Code>amount</Code>, or part of it as often as you
          like until nothing is left.
        </p>
        <CodeBlock label="Refund part of a payment">{examples.REFUND}</CodeBlock>
      </Section>

      <Section id="payment-links" title="Payment links">
        <p>
          A payment link is a page with a fixed amount that many people can pay. Each visitor gets
          an order of their own, with your link’s ID in <Code>paymentLinkId</Code>.
        </p>
        <CodeBlock label="Create a payment link">{examples.PAYMENT_LINK}</CodeBlock>
        <p>
          With <Code>maxPayments</Code>, the link closes when enough people have paid. A payment
          that is still pending holds its place.
        </p>
      </Section>

      <Section id="errors" title="Errors">
        <p>
          Every error looks like this. Let your code act on <Code>code</Code>, which never changes,
          and not on <Code>message</Code>, which may.
        </p>
        <CodeBlock label="An error">{examples.ERROR}</CodeBlock>
        <DocsTable
          label="Error codes"
          head={['Status', 'Code', 'Meaning']}
          rows={PUBLIC_ERRORS.map(({ status, code, meaning }) => [
            status,
            <Code key="c">{code}</Code>,
            meaning,
          ])}
        />
      </Section>

      <Section id="limits" title="Limits">
        <ul>
          <li>600 requests a minute for each key</li>
          <li>32 KB for each request</li>
          <li>20 working keys and 10 active webhooks for each business</li>
          <li>INR, USD, EUR and GBP</li>
          <li>
            Orders can be paid for 24 hours. Lists give at most 100 items at a time: pass{' '}
            <Code>nextCursor</Code> back as <Code>cursor</Code> to get more.
          </li>
        </ul>
      </Section>
    </DocsPage>
  );
}
