// Ranges are whole days on the viewer's own calendar, written as "2026-03-01".

const toDay = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');

export const PRESETS = [
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' },
] as const;

export function lastDays(days: number) {
  const from = new Date();
  from.setDate(from.getDate() - (days - 1));
  return { from: toDay(from), to: toDay(new Date()) };
}

export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
