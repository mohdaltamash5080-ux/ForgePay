'use client';

import { useState } from 'react';
import { lastDays, PRESETS } from '@/lib/date-range';
import { FilterSelect } from './ui';

export type RangeValue = { from: string; to: string } | null;
type Props = { value: RangeValue; onChange: (value: RangeValue) => void; allowAll?: boolean };

/** Ready-made ranges first, with exact dates for anything else. */
export function RangeFilter({ value, onChange, allowAll = false }: Props) {
  const preset = PRESETS.find(({ days }) => {
    const range = lastDays(days);
    return value?.from === range.from && value.to === range.to;
  });
  const [custom, setCustom] = useState(Boolean(value) && !preset);
  const selected = custom ? 'custom' : value ? String(preset?.days ?? 'custom') : 'all';

  function choose(choice: string) {
    setCustom(choice === 'custom');
    if (choice === 'all') onChange(null);
    else if (choice === 'custom') onChange(value ?? lastDays(30));
    else onChange(lastDays(Number(choice)));
  }
  const dateClass = 'min-h-10 rounded-md border border-line bg-surface px-2 text-sm';

  return (
    <>
      <FilterSelect label="Dates" value={selected} onChange={(e) => choose(e.target.value)}>
        {allowAll && <option value="all">All dates</option>}
        {PRESETS.map(({ days, label }) => (
          <option key={days} value={days}>
            {label}
          </option>
        ))}
        <option value="custom">Choose dates</option>
      </FilterSelect>
      {custom && value && (
        <span className="flex items-center gap-2 text-sm">
          <input
            type="date"
            aria-label="From"
            className={dateClass}
            value={value.from}
            max={value.to}
            onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })}
          />
          to
          <input
            type="date"
            aria-label="To"
            className={dateClass}
            value={value.to}
            min={value.from}
            onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })}
          />
        </span>
      )}
    </>
  );
}
