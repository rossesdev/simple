import { z } from 'zod';

import { ACCOUNT_IDS, DEFAULT_ACCOUNT_ID } from './accounts';
import { EXPENSE_CATEGORY_LABELS, type ExpenseCategory } from './categories';
import { daysBetween, today, toIsoDate } from './dateRule';
import { formatMonth } from './format';
import { monthOf } from './grouping';
import type { Movement, RecurrenceFrequency, Recurring } from './types';
import type { MovementDraft } from './validation';

/** The fields a person (form) or the AI (parsed sentence) provides for one recurring purchase. */
export type RecurringInput = Pick<
  Recurring,
  'name' | 'description' | 'amount' | 'category' | 'accountId' | 'dueDay'
>;

/** Unvalidated recurring purchase as it comes from the AI or the form. */
export interface RecurringDraft {
  name: string;
  description: string;
  amount: number;
  category: string | null;
  accountId: string;
  dueDay: number | null;
}

export type RecurringFieldErrors = Partial<Record<keyof RecurringInput, string>>;

export type RecurringValidation =
  { success: true; data: RecurringInput } | { success: false; errors: RecurringFieldErrors };

const EXPENSE_CATEGORY_IDS = Object.keys(EXPENSE_CATEGORY_LABELS) as [
  ExpenseCategory,
  ...ExpenseCategory[],
];

const DUE_DAY_ERROR = 'Elige un día entre 1 y 31';

const recurringInputSchema = z.object({
  name: z.string().trim().min(1, 'Falta el nombre').max(60, 'Nombre muy largo'),
  description: z.string().trim().max(200, 'Descripción muy larga').default(''),
  amount: z
    .number({ error: 'Falta el monto' })
    .int('El monto no lleva decimales')
    .positive('Falta el monto'),
  category: z.enum(EXPENSE_CATEGORY_IDS, { error: 'Elige una categoría' }),
  accountId: z.enum(ACCOUNT_IDS, { error: 'Elige una cuenta' }),
  dueDay: z
    .number({ error: DUE_DAY_ERROR })
    .int(DUE_DAY_ERROR)
    .min(1, DUE_DAY_ERROR)
    .max(31, DUE_DAY_ERROR),
});

export function validateRecurringInput(input: unknown): RecurringValidation {
  const result = recurringInputSchema.safeParse(input);
  if (result.success) return { success: true, data: result.data };
  const errors: RecurringFieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as keyof RecurringInput | undefined;
    if (field && !errors[field]) errors[field] = issue.message;
  }
  return { success: false, errors };
}

export function emptyRecurringDraft(): RecurringDraft {
  return {
    name: '',
    description: '',
    amount: 0,
    category: null,
    accountId: DEFAULT_ACCOUNT_ID,
    dueDay: null,
  };
}

export function draftFromRecurring({
  name,
  description = '',
  amount,
  category,
  accountId,
  dueDay,
}: Recurring): RecurringDraft {
  return { name, description, amount, category, accountId, dueDay };
}

/** How one frequency splits time. Periods are strings that sort in time order. */
interface PeriodRule {
  periodOf(date: string): string;
  next(period: string): string;
  dueDate(period: string, dueDay: number): string;
  label(period: string): string;
}

// A new frequency (weekly, quarterly…) is one more entry here.
const PERIOD_RULES: Record<RecurrenceFrequency, PeriodRule> = {
  monthly: {
    periodOf: monthOf,
    next(period) {
      const [year = 0, month = 1] = period.split('-').map(Number);
      // `month` is 1-based, so as a 0-based index it already points at the next month.
      return monthOf(toIsoDate(new Date(year, month, 1)));
    },
    dueDate(period, dueDay) {
      const [year = 0, month = 1] = period.split('-').map(Number);
      const lastDay = new Date(year, month, 0).getDate();
      return toIsoDate(new Date(year, month - 1, Math.min(dueDay, lastDay)));
    },
    label: formatMonth,
  },
};

export function currentPeriod(frequency: RecurrenceFrequency, now: Date = new Date()): string {
  return PERIOD_RULES[frequency].periodOf(today(now));
}

/** First period to pay: the current one, or the next if its due day already passed (likely paid). */
export function firstPeriod(
  frequency: RecurrenceFrequency,
  dueDay: number,
  now: Date = new Date(),
): string {
  const rule = PERIOD_RULES[frequency];
  const current = rule.periodOf(today(now));
  return rule.dueDate(current, dueDay) < today(now) ? rule.next(current) : current;
}

export function periodLabel(frequency: RecurrenceFrequency, period: string): string {
  return PERIOD_RULES[frequency].label(period);
}

export interface PendingPayment {
  recurring: Recurring;
  period: string;
  dueDate: string;
  /** Days from today to the due date; negative when overdue. */
  daysLeft: number;
}

export interface PaidPayment {
  recurring: Recurring;
  movement: Movement;
}

export interface RecurringStatus {
  /** Every unpaid period from `startPeriod` to now (or the first one, if still ahead), oldest due date first. */
  pending: PendingPayment[];
  /** Paid in the current period only. */
  paid: PaidPayment[];
}

/** Paid = an enabled movement linked to that recurring purchase and period. */
export function recurringStatus(
  recurrings: readonly Recurring[],
  payments: readonly Movement[],
  now: Date = new Date(),
): RecurringStatus {
  const todayIso = today(now);
  const paidBy = new Map(
    payments.filter((m) => !m.disabled).map((m) => [`${m.recurringId}:${m.period}`, m]),
  );
  const pending: PendingPayment[] = [];
  const paid: PaidPayment[] = [];

  for (const recurring of recurrings) {
    if (recurring.disabled) continue;
    const rule = PERIOD_RULES[recurring.frequency];
    const current = rule.periodOf(todayIso);
    // A purchase that starts next period still shows, so it doesn't vanish right after creating it.
    const last = recurring.startPeriod > current ? recurring.startPeriod : current;
    for (let period = recurring.startPeriod; period <= last; period = rule.next(period)) {
      const movement = paidBy.get(`${recurring.id}:${period}`);
      if (movement) {
        if (period === current) paid.push({ recurring, movement });
        continue;
      }
      const dueDate = rule.dueDate(period, recurring.dueDay);
      pending.push({ recurring, period, dueDate, daysLeft: daysBetween(todayIso, dueDate) });
    }
  }

  pending.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  paid.sort((a, b) => a.recurring.dueDay - b.recurring.dueDay);
  return { pending, paid };
}

/** 'Venció hace 3 días', 'Vence hoy', 'Vence mañana', 'Vence en 5 días'. */
export function dueLabel(daysLeft: number): string {
  if (daysLeft < 0) return `Venció hace ${-daysLeft} ${daysLeft === -1 ? 'día' : 'días'}`;
  if (daysLeft === 0) return 'Vence hoy';
  if (daysLeft === 1) return 'Vence mañana';
  return `Vence en ${daysLeft} días`;
}

/** The expense that pays `period`, dated today. An old period is named in the description. */
export function paymentDraft(
  recurring: Recurring,
  period: string,
  now: Date = new Date(),
): MovementDraft {
  const isCurrent = period === currentPeriod(recurring.frequency, now);
  return {
    type: 'expense',
    amount: recurring.amount,
    category: recurring.category,
    accountId: recurring.accountId,
    description: isCurrent
      ? recurring.name
      : `${recurring.name} (${periodLabel(recurring.frequency, period)})`,
    date: today(now),
  };
}

/** Shape of the model's JSON. Values are checked again with validateRecurringInput in the form. */
const modelResponseSchema = z.object({
  name: z.string(),
  amount: z.number(),
  category: z.string().nullable(),
  accountId: z.string(),
  dueDay: z.number().nullable(),
});

/** Parses the model's untrusted JSON into a draft. Returns null when the shape is wrong. */
export function parseRecurringModelResponse(json: unknown): RecurringDraft | null {
  const result = modelResponseSchema.safeParse(json);
  // The model doesn't fill the description; the person writes it in the form.
  return result.success ? { ...result.data, description: '' } : null;
}
