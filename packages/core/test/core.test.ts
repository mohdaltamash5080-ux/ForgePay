import { describe, expect, it } from 'vitest';
import {
  assertTransition,
  captureLines,
  PAYMENT_STATUSES,
  refundableAmount,
  refundLines,
  statusAfterRefund,
  type LedgerLine,
} from '../src/index.ts';

const total = (lines: LedgerLine[], direction: string) =>
  lines.filter((l) => l.direction === direction).reduce((sum, l) => sum + l.amount, 0n);

describe('payment states', () => {
  it('allows the normal path and refuses shortcuts and reversals', () => {
    expect(() => assertTransition('PENDING', 'AUTHORISED')).not.toThrow();
    expect(() => assertTransition('AUTHORISED', 'CAPTURED')).not.toThrow();
    expect(() => assertTransition('PENDING', 'CAPTURED')).toThrow(/cannot go from PENDING/);
    expect(() => assertTransition('CAPTURED', 'FAILED')).toThrow();
  });

  it.each(['FAILED', 'EXPIRED', 'CANCELLED', 'REFUNDED'] as const)('%s is final', (from) => {
    for (const to of PAYMENT_STATUSES) expect(() => assertTransition(from, to)).toThrow();
  });
});

describe('money rules', () => {
  it('writes balanced ledger lines, and a refund is the mirror of a capture', () => {
    for (const lines of [captureLines(49_900n), refundLines(49_900n)]) {
      expect(total(lines, 'DEBIT')).toBe(total(lines, 'CREDIT'));
    }
    expect(captureLines(5n)[0]).toEqual({ ...refundLines(5n)[1], direction: 'DEBIT' });
    expect(() => captureLines(0n)).toThrow(RangeError);
  });

  it('counts refunds in progress against what is left', () => {
    const totals = {
      capturedAmount: 100n,
      refundedAmount: 30n,
      refundPendingAmount: 40n,
      disputedAmount: 10n,
    };
    expect(refundableAmount(totals)).toBe(20n);
    expect(statusAfterRefund(100n, 99n)).toBe('PARTIALLY_REFUNDED');
    expect(statusAfterRefund(100n, 100n)).toBe('REFUNDED');
  });
});
