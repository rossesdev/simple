import { addDays, cutoffDate, cycleOf, daysBetween, dueDate, today } from './dateRule';
import type { Account, Movement } from './types';

export interface CreditCardStatus {
  /** What is owed today, COP. */
  debt: number;
  /** Limit minus debt; null without a limit. */
  available: number | null;
  /** Cutoff of the last closed statement and the day it must be paid by. */
  cutoff: string;
  dueDate: string;
  /** Still to pay of the closed statements (installments billed so far minus payments). */
  dueAmount: number;
  /** Billed so far in the open statement: paid after the next cutoff. */
  nextAmount: number;
  /** Interest on installment purchases in the closed statement; null without a rate. */
  estimatedInterest: number | null;
}

const CARD = 'tarjeta_credito';

/** Cutoff right after `cutoff`: the day after it is the month's last, billed in the next one. */
function nextCutoff(cutoff: string): string {
  return cycleOf(addDays(cutoff, 1));
}

/** Each installment of a charge: the cutoff it is billed in and its amount (remainder on the first). */
export function installmentsOf(
  movement: Pick<Movement, 'amount' | 'date' | 'installments'>,
): { cutoff: string; amount: number; remaining: number }[] {
  const count = movement.installments ?? 1;
  const part = Math.floor(movement.amount / count);
  const parts = [];
  let cutoff = cycleOf(movement.date);
  let remaining = movement.amount;
  for (let i = 0; i < count; i++) {
    const amount = i === 0 ? movement.amount - part * (count - 1) : part;
    parts.push({ cutoff, amount, remaining });
    remaining -= amount;
    cutoff = nextCutoff(cutoff);
  }
  return parts;
}

/**
 * Where the credit card stands on `now`: debt, available limit and what to pay by when.
 * Purchases (expenses, transfers out) add to the debt; payments (transfers in, income) lower it.
 */
export function creditCardStatus(
  movements: readonly Movement[],
  account: Pick<Account, 'balance' | 'creditLimit' | 'monthlyRate'>,
  now: Date = new Date(),
): CreditCardStatus {
  const openCutoff = cycleOf(today(now));
  const closedCutoff = cutoffDate(addDays(`${openCutoff.slice(0, 7)}-01`, -1).slice(0, 7));

  let billedClosed = 0;
  let billedOpen = 0;
  let paid = 0;
  let interest = 0;
  for (const movement of movements) {
    if (movement.disabled) continue;
    const isPayment =
      (movement.type === 'transfer' && movement.toAccountId === CARD) ||
      (movement.type === 'income' && movement.accountId === CARD);
    if (isPayment) {
      paid += movement.amount;
      continue;
    }
    if (movement.type === 'income' || movement.accountId !== CARD) continue;
    const installments = movement.installments ?? 1;
    for (const part of installmentsOf(movement)) {
      if (part.cutoff <= closedCutoff) billedClosed += part.amount;
      else if (part.cutoff === openCutoff) billedOpen += part.amount;
      // Colombian cards charge interest on the unpaid balance of purchases in 2+ installments.
      if (part.cutoff === closedCutoff && installments > 1) {
        interest += part.remaining * (account.monthlyRate ?? 0);
      }
    }
  }

  const debt = Math.max(0, -account.balance);
  const extraPaid = Math.max(0, paid - billedClosed);
  // shortcut: debt set by hand on the Accounts screen has no cutoff, so it only caps what is due.
  const dueAmount = Math.min(debt, Math.max(0, billedClosed - paid));
  return {
    debt,
    available: account.creditLimit === undefined ? null : account.creditLimit - debt,
    cutoff: closedCutoff,
    dueDate: dueDate(closedCutoff),
    dueAmount,
    nextAmount: Math.min(debt - dueAmount, Math.max(0, billedOpen - extraPaid)),
    estimatedInterest: account.monthlyRate === undefined ? null : Math.round(interest),
  };
}

/** Something is still due and the deadline is 3 days away or less (or already passed). */
export function isPaymentSoon(status: CreditCardStatus, now: Date = new Date()): boolean {
  return status.dueAmount > 0 && daysBetween(today(now), status.dueDate) <= 3;
}
