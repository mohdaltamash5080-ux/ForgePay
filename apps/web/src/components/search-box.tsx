'use client';

import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';

type Props = { label: string; value: string; onSearch: (value: string) => void };

/** Searches shortly after typing stops, rather than on every key. */
export function SearchBox({ label, value, onSearch }: Props) {
  const [text, setText] = useState(value);
  useEffect(() => {
    if (text.trim() === value) return;
    const timer = setTimeout(() => onSearch(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text, value, onSearch]);

  return (
    <span className="relative min-w-52 flex-1 sm:max-w-80">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
      />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={100}
        value={text}
        onChange={(event) => setText(event.target.value)}
        className="min-h-10 w-full rounded-md border border-line bg-surface pr-3 pl-9 text-sm placeholder:text-muted"
      />
    </span>
  );
}
