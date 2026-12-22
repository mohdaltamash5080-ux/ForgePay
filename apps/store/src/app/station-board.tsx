import type { ReactNode } from 'react';

/** The yellow sign at the end of every Indian railway platform. */
export function StationBoard({ children }: { children: ReactNode }) {
  return (
    <div className="relative">
      <div className="relative z-10 rounded-md border-4 border-ink bg-board px-5 py-7 text-center outline-6 outline-board sm:px-10 sm:py-9">
        {children}
      </div>
      <div aria-hidden="true" className="mx-auto flex w-3/5 justify-between">
        <span className="h-10 w-3.5 bg-ink sm:h-14" />
        <span className="h-10 w-3.5 bg-ink sm:h-14" />
      </div>
      <div aria-hidden="true" className="h-1 bg-ink" />
    </div>
  );
}
