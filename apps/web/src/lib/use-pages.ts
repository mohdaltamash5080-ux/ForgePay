'use client';

import type { Page } from '@forgepay/contracts';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { api } from './api';
import { useArea } from './session';

/** Loads a list one page at a time, for a "Show more" button. */
export function usePages<T>(path: string, refreshEvery = 10_000) {
  const { apiBase } = useArea();
  const query = useInfiniteQuery({
    queryKey: ['area', apiBase, 'pages', path],
    queryFn: ({ pageParam }) => {
      const cursor = pageParam && `${path.includes('?') ? '&' : '?'}cursor=${pageParam}`;
      return api<Page<T>>(apiBase + path + cursor);
    },
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: refreshEvery,
    placeholderData: keepPreviousData,
  });
  return { ...query, items: query.data?.pages.flatMap((page) => page.items) };
}
