'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { CATALOGUE, MOST_OF_ONE_ITEM, type ProductId } from '@/lib/catalogue';

export type Basket = { key: string; counts: Partial<Record<ProductId, number>> };

const NAME = 'chai-kart-basket';
const EMPTY: Basket = { key: '', counts: {} };
const listeners = new Set<() => void>();
let text: string | null = null;
let basket = EMPTY;

/** Browser storage can be switched off. Then the basket lasts until you leave. */
function read(): Basket {
  let saved = text;
  try {
    saved = localStorage.getItem(NAME);
  } catch {
    // keep what is in memory
  }
  if (saved !== text || (saved && basket === EMPTY)) {
    text = saved;
    try {
      const { key, counts } = JSON.parse(saved ?? '') as Basket;
      const known = CATALOGUE.flatMap(({ id }) => {
        const count = counts[id];
        return Number.isInteger(count) && count! > 0
          ? [[id, Math.min(count!, MOST_OF_ONE_ITEM)]]
          : [];
      });
      basket = { key, counts: Object.fromEntries(known) };
    } catch {
      basket = EMPTY;
    }
  }
  return basket;
}

function write(next: Basket) {
  basket = next;
  text = JSON.stringify(next);
  try {
    localStorage.setItem(NAME, text);
  } catch {
    // stays in memory
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener); // another tab changed it
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function useBasket() {
  const current = useSyncExternalStore(subscribe, read, () => EMPTY);
  // Every change gets a new key, because a changed basket is a new purchase.
  const setCount = useCallback((id: ProductId, count: number) => {
    const counts = { ...read().counts };
    delete counts[id];
    const wanted = Math.min(Math.max(count, 0), MOST_OF_ONE_ITEM);
    if (wanted) counts[id] = wanted;
    write({ key: crypto.randomUUID(), counts });
  }, []);
  const empty = useCallback(() => write(EMPTY), []);
  return { basket: current, setCount, empty };
}
