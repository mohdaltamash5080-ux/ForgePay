// Turns stored values into text people read.

/** 49900 INR becomes "₹499.00". Indian rupees use Indian digit grouping. */
export const formatMoney = (amount: number, currency: string) =>
  new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
  }).format(amount / 100);

/** A short form for chart axes, such as "₹1.2L". */
export const formatMoneyShort = (amount: number, currency: string) =>
  new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(amount / 100);

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { timeStyle: 'medium' });

/** For calendar days such as "2026-03-01", which have no time zone. */
export const formatDay = (day: string, options?: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...options,
    timeZone: 'UTC',
  });

export const formatPercent = (ratio: number) =>
  new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 1 }).format(ratio);

/** "499" or "499.5" becomes 49900 or 49950. Returns null if it is not an amount. */
export function parseAmount(text: string): number | null {
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(text.trim().replaceAll(',', ''));
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export const METHOD_NAMES = { UPI: 'UPI', CARD: 'Card', NETBANKING: 'Net banking' } as const;
