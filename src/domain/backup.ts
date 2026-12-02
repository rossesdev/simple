import { z } from 'zod';

import { ACCOUNT_IDS, ACCOUNT_NAMES } from './accounts';
import { EXPENSE_CATEGORY_LABELS, isCategoryValidForType } from './categories';
import {
  type Account,
  type BalanceAdjustment,
  type Debt,
  MOVEMENT_TYPES,
  type Movement,
  RECURRENCE_FREQUENCIES,
  type PlannedPayment,
  type Recurring,
} from './types';

/** Full copy of the phone's data. `settings` is left out: the Groq key never leaves the phone. */
export interface Snapshot {
  /** Dexie schema version (`db.verno`) the snapshot was taken with. */
  version: number;
  exportedAt: string;
  movements: Movement[];
  accounts: Account[];
  recurring: Recurring[];
  /** Missing in backups from before the debt screen (schema v3): restore keeps the phone's. */
  debts?: Debt[];
  plannedPayments?: PlannedPayment[];
  balanceAdjustments?: BalanceAdjustment[];
}

const movementSchema = z
  .object({
    id: z.number().int().positive(),
    type: z.enum(MOVEMENT_TYPES),
    amount: z.number().int().positive(),
    category: z.string().nullable(),
    accountId: z.enum(ACCOUNT_IDS),
    toAccountId: z.enum(ACCOUNT_IDS).optional(),
    installments: z.number().int().min(2).max(36).optional(),
    description: z.string(),
    date: z.iso.date(),
    rawText: z.string().optional(),
    recurringId: z.number().int().positive().optional(),
    period: z.string().optional(),
    disabled: z.boolean(),
    createdAt: z.number().int(),
    updatedAt: z.number().int(),
  })
  .refine((m) => isCategoryValidForType(m.type, m.category))
  .refine((m) => (m.type === 'transfer') === (m.toAccountId !== undefined))
  .refine((m) => (m.recurringId === undefined) === (m.period === undefined));

const recurringSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  description: z.string().optional(),
  amount: z.number().int().positive(),
  category: z.string().refine((c) => Object.hasOwn(EXPENSE_CATEGORY_LABELS, c)),
  accountId: z.enum(ACCOUNT_IDS),
  frequency: z.enum(RECURRENCE_FREQUENCIES),
  dueDay: z.number().int().min(1).max(31),
  startPeriod: z.string(),
  disabled: z.boolean(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});

const debtSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  anchorBalance: z.number().nonnegative(),
  anchorDate: z.iso.date(),
  annualRateEA: z.number().nonnegative(),
  monthlyPayment: z.number().int().nonnegative(),
  fixedExtra: z.number().int().nonnegative(),
  lifeInsuranceRate: z.number().nonnegative(),
  fixedInsurance: z.number().nonnegative(),
  cutoffDay: z.number().int().min(1).max(31),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});

const plannedPaymentSchema = z.object({
  debtId: z.number().int().positive(),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  extraAmount: z.number().int().positive(),
});

const balanceAdjustmentSchema = z.object({
  id: z.number().int().positive(),
  debtId: z.number().int().positive(),
  date: z.iso.date(),
  balance: z.number().nonnegative(),
  note: z.string().optional(),
  createdAt: z.number().int(),
});

const accountSchema = z.object({
  id: z.enum(ACCOUNT_IDS),
  name: z.string(),
  balance: z.number().int(),
  creditLimit: z.number().int().positive().optional(),
  monthlyRate: z.number().nonnegative().optional(),
});

const snapshotSchema = z
  .object({
    version: z.number().int().positive(),
    exportedAt: z.iso.datetime(),
    movements: z.array(movementSchema),
    // Each account at most once; ones added after the backup (tarjeta_credito, v5) start at 0,
    // since the repositories fail on a missing account.
    accounts: z
      .array(accountSchema)
      .refine((accounts) => new Set(accounts.map((a) => a.id)).size === accounts.length)
      .transform((accounts) =>
        ACCOUNT_IDS.map(
          (id) => accounts.find((a) => a.id === id) ?? { id, name: ACCOUNT_NAMES[id], balance: 0 },
        ),
      ),
    // Backups from before recurring purchases (schema v2) have none.
    recurring: z.array(recurringSchema).default([]),
    // All three or none: a debt without its plan would restore a different projection.
    debts: z.array(debtSchema).optional(),
    plannedPayments: z.array(plannedPaymentSchema).optional(),
    balanceAdjustments: z.array(balanceAdjustmentSchema).optional(),
  })
  .refine(
    (s) =>
      (s.debts === undefined) === (s.plannedPayments === undefined) &&
      (s.debts === undefined) === (s.balanceAdjustments === undefined),
  );

/** Checks a snapshot downloaded from the cloud before it replaces the phone's data. */
export function parseSnapshot(data: unknown, maxVersion: number): Snapshot {
  const snapshot = snapshotSchema.parse(data) as Snapshot;
  if (snapshot.version > maxVersion) {
    throw new Error(`Snapshot version ${snapshot.version} is newer than the app (${maxVersion})`);
  }
  return snapshot;
}
