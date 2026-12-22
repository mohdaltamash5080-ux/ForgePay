'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/** Keeps filters in the page address, so a filtered view can be reloaded or shared. */
export function useFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  function setFilters(changes: Record<string, string | null | undefined>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    router.replace(next.size > 0 ? `${pathname}?${next}` : pathname, { scroll: false });
  }
  return { get: (key: string) => params.get(key) ?? '', setFilters };
}

/** Builds "?a=1&b=2" from the values that are set. */
export function toQuery(values: Record<string, string | null | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) query.set(key, value);
  return query.size > 0 ? `?${query}` : '';
}
