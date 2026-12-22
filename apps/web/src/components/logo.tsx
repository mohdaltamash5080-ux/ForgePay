/** The ForgePay mark and name, traced from the brand image. */
export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5 text-xl font-bold tracking-tight">
      <svg viewBox="0 0 657 617" className="h-6 w-auto fill-accent" aria-hidden="true">
        <path d="M83 0H657L531 162H275L197 294H483L373 457H115L0 617V182Z" />
      </svg>
      <span>
        Forge<span className="text-accent">Pay</span>
      </span>
    </span>
  );
}
