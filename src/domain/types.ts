import type { AccountId } from './accounts';
import type { Category, ExpenseCategory } from './categories';

export const MOVEMENT_TYPES = ['income', 'expense', 'transfer'] as const;

export type MovementType = (typeof MOVEMENT_TYPES)[number];

export interface Movement {
  id?: number;
  type: MovementType;
  /** COP, integer, > 0. */
  amount: number;
  /** null for transfers. */
  category: Category | null;
  /** Source account (or receiving account for income). */
  accountId: AccountId;
  /** Only for transfers. */
  toAccountId?: AccountId;
  /** Only for credit card expenses: billed in this many monthly installments (2–36). Missing means 1. */
  installments?: number;
  description: string;
  /** 'YYYY-MM-DD' local date. Set on create (today or yesterday) and never changed by an edit. */
  date: string;
  /** Original spoken sentence. */
  rawText?: string;
  /** Set when this movement pays a recurring purchase. */
  recurringId?: number;
  /** Period it pays ('YYYY-MM' for monthly). Only with `recurringId`. */
  period?: string;
  /** Soft delete flag. */
  disabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export const RECURRENCE_FREQUENCIES = ['monthly'] as const;

export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

/** A purchase that repeats (subscription, dog food…). Paying it creates a linked expense. */
export interface Recurring {
  id?: number;
  name: string;
  /** Free notes. Missing on purchases created before it existed. */
  description?: string;
  /** COP, integer, > 0. Default for each payment; the payment itself can differ. */
  amount: number;
  category: ExpenseCategory;
  accountId: AccountId;
  frequency: RecurrenceFrequency;
  /** Monthly: day of the month 1–31; shorter months use their last day. */
  dueDay: number;
  /** First period that must be paid: the one it was created in. */
  startPeriod: string;
  /** Soft delete flag. */
  disabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Account {
  id: AccountId;
  name: string;
  /** Current balance in COP. */
  balance: number;
  /** Credit card only: limit in COP. Unset means the card shows like any account. */
  creditLimit?: number;
  /** Credit card only: monthly rate (0.0189 for 1,89 % E.M.) to estimate installment interest. */
  monthlyRate?: number;
}

export interface Setting {
  key: string;
  value: string;
}

/** The mortgage. Its terms come from the bank statement; the projection is never stored. */
export interface Debt {
  id?: number;
  name: string;
  /** Known balance (statement or last adjustment), COP with cents. */
  anchorBalance: number;
  /** 'YYYY-MM-DD' of that balance: the close of a billing period. */
  anchorDate: string;
  /** Effective annual rate, 0.113 for 11,30 % E.A. */
  annualRateEA: number;
  /** Mandatory installment, COP. */
  monthlyPayment: number;
  /** Fixed extra paid every month on top of the installment, COP. */
  fixedExtra: number;
  /** Life insurance as a fraction of (balance + interest). */
  lifeInsuranceRate: number;
  /** Fire and earthquake insurance, COP per month. */
  fixedInsurance: number;
  /** Billing periods close on this day of the month. */
  cutoffDay: number;
  createdAt: number;
  updatedAt: number;
}

/** Extra payment planned for one billing period, on top of the installment and fixed extra. */
export interface PlannedPayment {
  debtId: number;
  /** 'YYYY-MM' billing period. */
  period: string;
  /** COP, integer, > 0. */
  extraAmount: number;
}

/** Balance read from a bank statement. The latest one becomes the debt's anchor. */
export interface BalanceAdjustment {
  id?: number;
  debtId: number;
  /** 'YYYY-MM-DD' of the statement. */
  date: string;
  balance: number;
  note?: string;
  createdAt: number;
}
