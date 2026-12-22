import { Shop } from './shop';
import { StationBoard } from './station-board';

const STEPS = [
  'The shop works out the price and creates an order at ForgePay.',
  'You pay on ForgePay’s own page, so the shop never sees how.',
  'ForgePay sends the shop a signed message that the money is in.',
  'The shop checks the signature and the amount, then packs the parcel.',
];

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-5 pt-10 pb-20 sm:px-8 sm:pt-14">
      <StationBoard>
        <p lang="hi" className="text-2xl font-bold sm:text-4xl">
          चाय कार्ट
        </p>
        <h1 className="wide text-5xl leading-none font-black tracking-tight sm:text-7xl">
          Chai Kart
        </h1>
        <p className="mt-3 text-base font-semibold sm:text-lg">
          Tea, a kettle and cups for the journey
        </p>
      </StationBoard>
      <Shop />
      <section
        aria-labelledby="how"
        className="mt-20 grid gap-6 md:grid-cols-[16rem_1fr] md:gap-12"
      >
        <h2 id="how" className="wide text-2xl font-extrabold tracking-tight">
          What happens when you pay
        </h2>
        <ol className="grid gap-4 sm:grid-cols-2 sm:gap-x-10">
          {STEPS.map((step, index) => (
            <li key={step} className="flex gap-3 border-t-2 border-ink pt-3">
              <span className="font-extrabold">{index + 1}</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
