import { z } from 'zod';

import { ACCOUNT_IDS } from './accounts';
import { EXPENSE_CATEGORY_LABELS, isCategoryValidForType } from './categories';
import {
  type Account,
  MOVEMENT_TYPES,
  type Movement,
  RECURRENCE_FREQUENCIES,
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
}

const movementSchema = z
  .object({
    id: z.number().int().positive(),
    type: z.enum(MOVEMENT_TYPES),
    amount: z.number().int().positive(),
    category: z.string().nullable(),
    accountId: z.enum(ACCOUNT_IDS),
    toAccountId: z.enum(ACCOUNT_IDS).optional(),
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

const accountSchema = z.object({
  id: z.enum(ACCOUNT_IDS),
  name: z.string(),
  balance: z.number().int(),
});

const snapshotSchema = z.object({
  version: z.number().int().positive(),
  exportedAt: z.iso.datetime(),
  movements: z.array(movementSchema),
  // Every account exactly once: the repositories fail on a missing one.
  accounts: z
    .array(accountSchema)
    .refine(
      (accounts) =>
        accounts.length === ACCOUNT_IDS.length &&
        ACCOUNT_IDS.every((id) => accounts.some((a) => a.id === id)),
    ),
  // Backups from before recurring purchases (schema v2) have none.
  recurring: z.array(recurringSchema).default([]),
});

/** Checks a snapshot downloaded from the cloud before it replaces the phone's data. */
export function parseSnapshot(data: unknown, maxVersion: number): Snapshot {
  const snapshot = snapshotSchema.parse(data) as Snapshot;
  if (snapshot.version > maxVersion) {
    throw new Error(`Snapshot version ${snapshot.version} is newer than the app (${maxVersion})`);
  }
  return snapshot;
}
