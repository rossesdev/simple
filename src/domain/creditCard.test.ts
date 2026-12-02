import { describe, expect, it } from 'vitest';

import { creditCardStatus, installmentsOf, isPaymentSoon } from './creditCard';
import type { Movement } from './types';

// Dec 2, 2026: the Nov 29 statement is closed (due Dec 9); Dec 30 is open.
const now = new Date(2026, 11, 2, 12, 0);

function movement(fields: Partial<Movement>): Movement {
  return {
    type: 'expense',
    amount: 100_000,
    category: 'food',
    accountId: 'tarjeta_credito',
    description: 'Compra',
    date: '2026-11-10',
    disabled: false,
    createdAt: 0,
    updatedAt: 0,
    ...fields,
  };
}

function payment(amount: number, date = '2026-12-01'): Movement {
  return movement({
    type: 'transfer',
    category: null,
    accountId: 'ahorros',
    toAccountId: 'tarjeta_credito',
    amount,
    date,
  });
}

const card = { balance: 0, creditLimit: 2_000_000 };

describe('installmentsOf', () => {
  it('splits a purchase over the next cutoffs, remainder on the first', () => {
    expect(installmentsOf({ amount: 100_000, date: '2026-11-30', installments: 3 })).toEqual([
      { cutoff: '2026-12-30', amount: 33_334, remaining: 100_000 },
      { cutoff: '2027-01-30', amount: 33_333, remaining: 66_666 },
      { cutoff: '2027-02-27', amount: 33_333, remaining: 33_333 },
    ]);
  });
});

describe('creditCardStatus', () => {
  it('bills a one-installment purchase in its statement and one after the cutoff in the next', () => {
    const status = creditCardStatus(
      [movement({}), movement({ date: '2026-11-30', amount: 50_000 })],
      { ...card, balance: -150_000 },
      now,
    );
    expect(status).toEqual({
      debt: 150_000,
      available: 1_850_000,
      cutoff: '2026-11-29',
      dueDate: '2026-12-09',
      dueAmount: 100_000,
      nextAmount: 50_000,
      estimatedInterest: null,
    });
  });

  it('bills one installment per statement', () => {
    const purchase = movement({ date: '2026-10-15', amount: 300_000, installments: 3 });
    const status = creditCardStatus([purchase], { ...card, balance: -300_000 }, now);
    // Oct 30 and Nov 29 billed, Dec 30 open.
    expect(status.dueAmount).toBe(200_000);
    expect(status.nextAmount).toBe(100_000);
    expect(status.available).toBe(1_700_000);
  });

  it('lowers what is due with payments, and carries extra to the next statement', () => {
    const purchases = [movement({}), movement({ date: '2026-12-01', amount: 80_000 })];
    const partial = creditCardStatus(
      [...purchases, payment(40_000)],
      { ...card, balance: -140_000 },
      now,
    );
    expect(partial.dueAmount).toBe(60_000);
    expect(partial.nextAmount).toBe(80_000);
    const extra = creditCardStatus(
      [...purchases, payment(130_000)],
      { ...card, balance: -50_000 },
      now,
    );
    expect(extra.dueAmount).toBe(0);
    expect(extra.nextAmount).toBe(50_000);
  });

  it('never asks for more than the debt, and ignores disabled movements', () => {
    const status = creditCardStatus(
      [movement({}), movement({ amount: 900_000, disabled: true })],
      { balance: -30_000 },
      now,
    );
    expect(status.dueAmount).toBe(30_000);
    expect(status.available).toBeNull();
  });

  it('estimates interest only on purchases in 2 or more installments', () => {
    const status = creditCardStatus(
      [movement({ date: '2026-10-15', amount: 300_000, installments: 3 }), movement({})],
      { ...card, balance: -400_000, monthlyRate: 0.02 },
      now,
    );
    // Second installment: 200.000 still owed at 2 %.
    expect(status.estimatedInterest).toBe(4_000);
  });
});

describe('isPaymentSoon', () => {
  const status = creditCardStatus([movement({})], { balance: -100_000 }, now);

  it('warns from 3 days before the due date, and after it', () => {
    expect(isPaymentSoon(status, new Date(2026, 11, 5))).toBe(false);
    expect(isPaymentSoon(status, new Date(2026, 11, 6))).toBe(true);
    expect(isPaymentSoon(status, new Date(2026, 11, 9))).toBe(true);
  });

  it('stays quiet when nothing is due', () => {
    expect(isPaymentSoon({ ...status, dueAmount: 0 }, new Date(2026, 11, 8))).toBe(false);
  });
});
