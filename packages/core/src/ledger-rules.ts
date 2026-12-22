// Double-entry bookkeeping: every movement is written twice, once where the
// money comes from and once where it goes. The two sides must be equal.
//
//   PROVIDER_CLEARING  money the payment provider holds for us (an asset)
//   MERCHANT_BALANCE   money we owe the merchant (a liability)

export type LedgerAccountType = 'PROVIDER_CLEARING' | 'MERCHANT_BALANCE';
export type LedgerLine = {
  account: LedgerAccountType;
  direction: 'DEBIT' | 'CREDIT';
  amount: bigint;
};

function assertPositive(amount: bigint) {
  if (amount <= 0n) throw new RangeError('A ledger amount must be greater than zero');
}

/** A customer paid: the provider holds more, and we owe the merchant more. */
export function captureLines(amount: bigint): LedgerLine[] {
  assertPositive(amount);
  return [
    { account: 'PROVIDER_CLEARING', direction: 'DEBIT', amount },
    { account: 'MERCHANT_BALANCE', direction: 'CREDIT', amount },
  ];
}

/** Money went back to the customer: the exact opposite of a capture. */
export function refundLines(amount: bigint): LedgerLine[] {
  assertPositive(amount);
  return [
    { account: 'MERCHANT_BALANCE', direction: 'DEBIT', amount },
    { account: 'PROVIDER_CLEARING', direction: 'CREDIT', amount },
  ];
}
