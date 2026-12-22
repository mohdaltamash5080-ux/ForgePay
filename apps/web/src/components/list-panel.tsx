'use client';

import type { ReactNode } from 'react';
import { Button, cn, ErrorState, LoadingRows } from '@/components/ui';
import type { usePages } from '@/lib/use-pages';

type Props<T> = {
  pages: ReturnType<typeof usePages<T>>;
  /** What the list holds, e.g. "transactions". */
  name: string;
  empty: ReactNode;
  children: (items: T[]) => ReactNode;
};

/** The frame every list shares: loading, error, empty, rows and "Show more". */
export function ListPanel<T>({ pages, name, empty, children }: Props<T>) {
  const { items } = pages;
  return (
    <section
      aria-label={name}
      className={cn(
        'overflow-hidden rounded-lg border border-line bg-surface transition-opacity [&_thead]:border-t-0',
        pages.isPlaceholderData && 'opacity-60',
      )}
    >
      {pages.isPending && <LoadingRows label={`Loading ${name}`} />}
      {pages.error && !items && (
        <ErrorState message={pages.error.message} onRetry={() => void pages.refetch()} />
      )}
      {items?.length === 0 && empty}
      {items && items.length > 0 && children(items)}
      {pages.hasNextPage && (
        <div className="border-t border-line p-3">
          <Button
            variant="ghost"
            className="w-full"
            disabled={pages.isFetchingNextPage}
            onClick={() => void pages.fetchNextPage()}
          >
            {pages.isFetchingNextPage ? 'Loading…' : `Show more ${name}`}
          </Button>
        </div>
      )}
    </section>
  );
}
