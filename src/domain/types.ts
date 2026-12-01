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
}

export interface Setting {
  key: string;
  value: string;
}
