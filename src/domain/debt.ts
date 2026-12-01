import { z } from 'zod';

import { today, toIsoDate } from './dateRule';
import { parseAmountText } from './draft';
import { formatAmount } from './format';
import { monthOf } from './grouping';
import type { Debt, Movement, PlannedPayment } from './types';

/** The mortgage as of the Nov 2026 statement. Seeded so the screen works without setup. */
export const DEFAULT_DEBT: Omit<Debt, 'id' | 'createdAt' | 'updatedAt'> = {
  name: 'Crédito apartamento',
  // Previous balance − capital paid. The statement prints 58.751.062,22: that already adds
  // December's insurance (≈ 48.352), which the projection charges itself.
  anchorBalance: 58_702_710.22,
  anchorDate: '2026-11-17',
  annualRateEA: 0.113,
  monthlyPayment: 940_000,
  fixedExtra: 60_000,
  lifeInsuranceRate: 0.0002213,
  fixedInsurance: 35_242,
  cutoffDay: 17,
};

/** Planned extra payments per billing period, on top of installment + fixed extra. */
export const DEFAULT_PLANNED_EXTRAS: Readonly<Record<string, number>> = {
  '2026-12': 3_000_000,
  '2027-01': 2_000_000,
  '2027-02': 11_000_000,
  '2027-03': 4_000_000,
  '2027-04': 4_000_000,
  '2027-05': 4_000_000,
  '2027-06': 4_000_000,
  '2027-07': 7_600_000,
  '2027-08': 4_000_000,
  '2027-09': 4_000_000,
  '2027-10': 4_000_000,
  '2027-11': 4_000_000,
  '2027-12': 4_000_000,
};

/** Loan terms, as the bank statement shows them. */
export interface DebtParams {
  /** Balance at the close of the period before `startPeriod`. */
  anchorBalance: number;
  /** First period to project ('YYYY-MM'). */
  startPeriod: string;
  /** Effective annual rate, 0.113 for 11,30 % E.A. */
  annualRateEA: number;
  /** Mandatory installment, COP. */
  monthlyPayment: number;
  /** Fixed extra paid every month on top of the installment, COP. */
  fixedExtra: number;
  /** Life insurance as a fraction of (balance + interest), 0.0002213 for 0,02213 %. */
  lifeInsuranceRate: number;
  /** Fire and earthquake insurance, COP per month. */
  fixedInsurance: number;
}

export interface DebtRow {
  period: string;
  startBalance: number;
  interest: number;
  insurance: number;
  payment: number;
  toCapital: number;
  endBalance: number;
  source: 'real' | 'plan';
}

export interface Projection {
  rows: DebtRow[];
  /** Last period with a balance left, null when the plan never pays it off. */
  payoffPeriod: string | null;
  totalInterest: number;
  totalInsurance: number;
  totalPaid: number;
  /** Some month's payment did not cover interest and insurance. */
  growing: boolean;
}

const MAX_MONTHS = 360;
const round2 = (n: number) => Math.round(n * 100) / 100;

export const monthlyRate = (annualRateEA: number) => Math.pow(1 + annualRateEA, 1 / 12) - 1;

export function nextPeriod(period: string): string {
  const [year = 0, month = 1] = period.split('-').map(Number);
  // `month` is 1-based, so as a 0-based index it already points at the next month.
  return monthOf(toIsoDate(new Date(year, month, 1)));
}

/** Billing period a date falls in. Periods run from the day after the cutoff to the cutoff and are named by the month they close in. */
export function periodOf(date: string, cutoffDay: number): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return monthOf(toIsoDate(new Date(year, month - 1 + (day > cutoffDay ? 1 : 0), 1)));
}

/** 'YYYY-MM-DD' of the latest period close on or before `date`: where a statement balance sits. */
export function lastCutoffDate(date: string, cutoffDay: number): string {
  const [year = 0, month = 1] = date.split('-').map(Number);
  // Short months close on their last day.
  const closeOf = (y: number, m: number) =>
    toIsoDate(new Date(y, m - 1, Math.min(cutoffDay, new Date(y, m, 0).getDate())));
  const thisMonth = closeOf(year, month);
  return thisMonth <= date ? thisMonth : closeOf(year, month - 1);
}

/** Sum of active debt expenses per billing period. With a single debt, every 'debts' expense pays it. */
export function realPaymentsByPeriod(
  movements: Movement[],
  cutoffDay: number,
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const m of movements) {
    if (m.disabled || m.type !== 'expense' || m.category !== 'debts') continue;
    const period = periodOf(m.date, cutoffDay);
    totals[period] = (totals[period] ?? 0) + m.amount;
  }
  return totals;
}

/**
 * Month by month: balance grows with interest and insurance and drops with the payment.
 * Past periods use only what was paid. The current period uses what was paid or the plan,
 * whichever is larger, so an early payment doesn't hide the rest of the month's plan.
 */
export function projectDebt(
  debt: DebtParams,
  realPayments: Record<string, number>,
  plannedExtra: Record<string, number>,
  currentPeriod: string,
): Projection {
  const rate = monthlyRate(debt.annualRateEA);
  const rows: DebtRow[] = [];
  let balance = debt.anchorBalance;
  let period = debt.startPeriod;
  let totalInterest = 0;
  let totalInsurance = 0;
  let totalPaid = 0;
  let growing = false;

  for (let i = 0; i < MAX_MONTHS && balance > 0.5; i++) {
    const interest = round2(balance * rate);
    const insurance = round2((balance + interest) * debt.lifeInsuranceRate + debt.fixedInsurance);
    const owed = balance + interest + insurance;
    const real = realPayments[period] ?? 0;
    const plan = debt.monthlyPayment + debt.fixedExtra + (plannedExtra[period] ?? 0);
    const isReal = period < currentPeriod || (period === currentPeriod && real >= plan);
    const payment = Math.min(isReal ? real : Math.max(real, plan), owed);
    const endBalance = round2(owed - payment);
    if (endBalance > balance) growing = true;

    rows.push({
      period,
      startBalance: balance,
      interest,
      insurance,
      payment,
      toCapital: round2(payment - interest - insurance),
      endBalance,
      source: isReal ? 'real' : 'plan',
    });
    totalInterest += interest;
    totalInsurance += insurance;
    totalPaid += payment;
    balance = endBalance;
    period = nextPeriod(period);
  }

  const last = rows.at(-1);
  return {
    rows,
    payoffPeriod: balance <= 0.5 && last ? last.period : null,
    totalInterest: round2(totalInterest),
    totalInsurance: round2(totalInsurance),
    totalPaid: round2(totalPaid),
    growing,
  };
}

export interface DebtView {
  debt: Debt;
  projection: Projection;
  /** Billing period today falls in. */
  currentPeriod: string;
  /** Balance at the start of the current period (the anchor if that is still ahead). */
  currentBalance: number;
  /** Share of the anchor balance already paid, 0 to 1. */
  progress: number;
  /** Periods from the current one to the payoff, both included. */
  monthsLeft: number;
  /** Interest and insurance in real rows (paid) and plan rows (still to pay). */
  interestPaid: number;
  interestPending: number;
  insurancePaid: number;
  insurancePending: number;
  /** Inputs of the projection, to recompute it with a different plan. */
  realPayments: Record<string, number>;
  plannedExtra: Record<string, number>;
}

const paramsOf = (debt: Debt): DebtParams => ({
  ...debt,
  // The anchor closes a period, so the projection starts with the next one.
  startPeriod: nextPeriod(periodOf(debt.anchorDate, debt.cutoffDay)),
});

/** Joins what Dexie stores into the projection the Debt screen shows. */
export function debtView(
  debt: Debt,
  movements: Movement[],
  planned: PlannedPayment[],
  now: Date = new Date(),
): DebtView {
  const current = periodOf(today(now), debt.cutoffDay);
  const realPayments = realPaymentsByPeriod(movements, debt.cutoffDay);
  const plannedExtra = Object.fromEntries(planned.map((p) => [p.period, p.extraAmount]));
  const projection = projectDebt(paramsOf(debt), realPayments, plannedExtra, current);
  const row = projection.rows.find((r) => r.period === current);
  const lastRow = projection.rows.at(-1);
  // Past the payoff period there is no row for today: the debt is paid.
  const isPaid =
    lastRow !== undefined && lastRow.period < current && projection.payoffPeriod !== null;
  const currentBalance = row?.startBalance ?? (isPaid ? 0 : debt.anchorBalance);
  const sum = (source: DebtRow['source'], field: 'interest' | 'insurance') =>
    round2(projection.rows.reduce((t, r) => (r.source === source ? t + r[field] : t), 0));
  return {
    debt,
    projection,
    currentPeriod: current,
    currentBalance,
    progress:
      debt.anchorBalance > 0
        ? Math.min(1, Math.max(0, 1 - currentBalance / debt.anchorBalance))
        : 1,
    monthsLeft: projection.rows.filter((r) => r.period >= current).length,
    interestPaid: sum('real', 'interest'),
    interestPending: sum('plan', 'interest'),
    insurancePaid: sum('real', 'insurance'),
    insurancePending: sum('plan', 'insurance'),
    realPayments,
    plannedExtra,
  };
}

/**
 * "Same extra from…": the periods that must carry `amount` so it applies from `from` until the
 * payoff that amount itself reaches. Empty for 0 (no extra) or when the plan never pays off.
 */
export function periodsForSameExtra(view: DebtView, from: string, amount: number): string[] {
  if (amount <= 0) return [];
  const extras: Record<string, number> = {};
  for (const [period, extra] of Object.entries(view.plannedExtra)) {
    if (period < from) extras[period] = extra;
  }
  for (let i = 0, p = from; i < MAX_MONTHS; i++, p = nextPeriod(p)) extras[p] = amount;
  const projection = projectDebt(
    paramsOf(view.debt),
    view.realPayments,
    extras,
    view.currentPeriod,
  );
  if (!projection.payoffPeriod) return [];
  const periods: string[] = [];
  for (let p = from; p <= projection.payoffPeriod; p = nextPeriod(p)) periods.push(p);
  return periods;
}

/** Loan terms the setup form edits. The balance has its own flow (statement adjustment). */
export type DebtSettings = Pick<
  Debt,
  | 'name'
  | 'annualRateEA'
  | 'monthlyPayment'
  | 'fixedExtra'
  | 'lifeInsuranceRate'
  | 'fixedInsurance'
  | 'cutoffDay'
>;

/** The form's fields as typed: rates in percent, amounts in COP. */
export type DebtSettingsText = Record<keyof DebtSettings, string>;

export type DebtSettingsErrors = Partial<Record<keyof DebtSettings, string>>;

const COP = (message: string) => z.number().int(message).nonnegative(message);

export const debtSettingsSchema = z.object({
  name: z.string().trim().min(1, 'Falta el nombre').max(60, 'Nombre muy largo'),
  annualRateEA: z.number().positive('Falta la tasa').lt(1, 'Tasa muy alta'),
  monthlyPayment: COP('Falta la cuota').positive('Falta la cuota'),
  fixedExtra: COP('Monto inválido'),
  lifeInsuranceRate: z.number().nonnegative('Tasa inválida').lt(0.01, 'Tasa muy alta'),
  fixedInsurance: COP('Monto inválido'),
  cutoffDay: z
    .number()
    .int('Elige un día entre 1 y 31')
    .min(1, 'Elige un día entre 1 y 31')
    .max(31, 'Elige un día entre 1 y 31'),
});

/** 0.113 → '11,3'; 0.0002213 → '0,02213'. */
function percentText(rate: number): string {
  return String(Math.round(rate * 1e8) / 1e6).replace('.', ',');
}

/** '11,30' or '11.30' → 0.113; NaN when it isn't one number. */
function parsePercent(text: string): number {
  const trimmed = text.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return Number.NaN;
  // Rounded so 11,3 % is 0.113 and not 0.11300000000000002.
  return Math.round(Number(trimmed) * 1e6) / 1e8;
}

export function debtSettingsText(debt: DebtSettings): DebtSettingsText {
  return {
    name: debt.name,
    annualRateEA: percentText(debt.annualRateEA),
    monthlyPayment: formatAmount(debt.monthlyPayment),
    fixedExtra: formatAmount(debt.fixedExtra),
    lifeInsuranceRate: percentText(debt.lifeInsuranceRate),
    fixedInsurance: formatAmount(debt.fixedInsurance),
    cutoffDay: String(debt.cutoffDay),
  };
}

export function parseDebtSettings(
  text: DebtSettingsText,
): { success: true; data: DebtSettings } | { success: false; errors: DebtSettingsErrors } {
  const digits = (t: string) => (/\d/.test(t) ? parseAmountText(t) : Number.NaN);
  const result = debtSettingsSchema.safeParse({
    name: text.name,
    annualRateEA: parsePercent(text.annualRateEA),
    monthlyPayment: digits(text.monthlyPayment),
    fixedExtra: text.fixedExtra.trim() ? digits(text.fixedExtra) : 0,
    lifeInsuranceRate: parsePercent(text.lifeInsuranceRate),
    fixedInsurance: text.fixedInsurance.trim() ? digits(text.fixedInsurance) : 0,
    cutoffDay: /^\s*\d+\s*$/.test(text.cutoffDay) ? Number(text.cutoffDay) : Number.NaN,
  });
  if (result.success) return { success: true, data: result.data };
  const errors: DebtSettingsErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as keyof DebtSettings;
    errors[field] ??= issue.message;
  }
  return { success: false, errors };
}
