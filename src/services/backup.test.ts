import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAccountRepository } from '../db/accountRepository';
import { AppDatabase } from '../db/db';
import { createMovementRepository } from '../db/movementRepository';
import { createRecurringRepository } from '../db/recurringRepository';
import { createSettingsRepository } from '../db/settingsRepository';
import type { Snapshot } from '../domain/backup';
import { today } from '../domain/dateRule';
import { type BackupStore, createBackupService } from './backup';

let db: AppDatabase;
let testNumber = 0;

function memoryStore(): BackupStore & { rows: Map<string, Snapshot> } {
  const rows = new Map<string, Snapshot>();
  return {
    rows,
    put: vi.fn(async (date: string, snapshot: Snapshot) => {
      rows.set(date, structuredClone(snapshot));
    }),
    list: async () => [...rows.keys()].sort().reverse(),
    get: async (date) => structuredClone(rows.get(date)),
  };
}

async function contents(): Promise<{
  movements: unknown[];
  accounts: unknown[];
  recurring: unknown[];
  debts: unknown[];
  plannedPayments: unknown[];
  balanceAdjustments: unknown[];
}> {
  return {
    movements: await db.movements.toArray(),
    accounts: await db.accounts.toArray(),
    recurring: await db.recurring.toArray(),
    debts: await db.debts.toArray(),
    plannedPayments: await db.plannedPayments.toArray(),
    balanceAdjustments: await db.balanceAdjustments.toArray(),
  };
}

/** Edits every debt table, so a restore has something to undo. */
async function changeDebt(): Promise<void> {
  const [debt] = await db.debts.toArray();
  const debtId = debt?.id ?? 0;
  await db.debts.update(debtId, { anchorBalance: 1 });
  await db.plannedPayments.put({ debtId, period: '2027-02', extraAmount: 1 });
  await db.balanceAdjustments.add({ debtId, date: today(), balance: 1, createdAt: 0 });
}

async function addNetflixPaid(): Promise<void> {
  const recurringId = await createRecurringRepository(db).create({
    name: 'Netflix',
    amount: 45000,
    category: 'subscriptions',
    accountId: 'nequi',
    dueDay: 15,
  });
  await createMovementRepository(db).createPayment(
    {
      type: 'expense',
      amount: 45000,
      category: 'subscriptions',
      accountId: 'nequi',
      description: 'Netflix',
      date: today(),
    },
    { recurringId, period: today().slice(0, 7) },
  );
}

async function addLunch(): Promise<void> {
  await createMovementRepository(db).createMany(
    [
      {
        type: 'expense',
        amount: 20000,
        category: 'food',
        accountId: 'nequi',
        description: 'Almuerzo',
        date: today(),
      },
    ],
    'almuerzo 20 mil con nequi',
  );
}

beforeEach(() => {
  db = new AppDatabase(`backup-test-${++testNumber}`);
});

afterEach(async () => {
  await db.delete();
});

describe('backupService', () => {
  it('does not upload when there are no movements', async () => {
    const store = memoryStore();
    expect(await createBackupService(store, db).upload()).toBe(false);
    expect(store.put).not.toHaveBeenCalled();
  });

  it('uploads today without the settings, and restores exactly what was uploaded', async () => {
    const store = memoryStore();
    const backup = createBackupService(store, db);
    await createAccountRepository(db).setBalance('ahorros', 500000);
    await addLunch();
    await addNetflixPaid();
    await createSettingsRepository(db).setApiKey('gsk_test');
    const before = await contents();

    expect(await backup.upload()).toBe(true);
    expect(await backup.list()).toEqual([today()]);
    expect(store.rows.get(today())).not.toHaveProperty('settings');

    await addLunch();
    await createAccountRepository(db).setBalance('efectivo', 1);
    await changeDebt();
    await backup.restore(today());

    expect(await contents()).toEqual(before);
    expect(await createSettingsRepository(db).getApiKey()).toBe('gsk_test');
  });

  it('leaves the phone untouched when the backup is invalid or from a newer app', async () => {
    const store = memoryStore();
    const backup = createBackupService(store, db);
    await addLunch();
    await backup.upload();
    const good = store.rows.get(today())!;
    await addLunch();
    const before = await contents();

    store.rows.set('2026-01-01', {
      ...good,
      accounts: [...good.accounts, ...good.accounts.slice(0, 1)],
    });
    await expect(backup.restore('2026-01-01')).rejects.toThrow();
    store.rows.set('2026-01-02', { ...good, version: db.verno + 1 });
    await expect(backup.restore('2026-01-02')).rejects.toThrow(/newer/);
    await expect(backup.restore('2026-01-03')).rejects.toThrow();
    store.rows.set('2026-01-04', { ...good, plannedPayments: undefined });
    await expect(backup.restore('2026-01-04')).rejects.toThrow();

    expect(await contents()).toEqual(before);
  });

  it('restores a backup from before the credit card with its balance at 0', async () => {
    const store = memoryStore();
    const backup = createBackupService(store, db);
    await addLunch();
    await backup.upload();
    const good = store.rows.get(today())!;
    const accounts = good.accounts.filter((a) => a.id !== 'tarjeta_credito');
    store.rows.set('2026-01-01', { ...good, accounts });

    await backup.restore('2026-01-01');

    expect(await db.accounts.get('tarjeta_credito')).toEqual({
      id: 'tarjeta_credito',
      name: 'Tarjeta de crédito',
      balance: 0,
    });
  });

  it('keeps the credit card limit and rate across a backup', async () => {
    const store = memoryStore();
    const backup = createBackupService(store, db);
    await addLunch();
    await db.accounts.update('tarjeta_credito', { creditLimit: 5_000_000, monthlyRate: 0.0189 });
    await backup.upload();
    await db.accounts.update('tarjeta_credito', { creditLimit: undefined, monthlyRate: undefined });

    await backup.restore(today());

    expect(await db.accounts.get('tarjeta_credito')).toMatchObject({
      creditLimit: 5_000_000,
      monthlyRate: 0.0189,
    });
  });

  it('restores a backup from before recurring purchases', async () => {
    const store = memoryStore();
    const backup = createBackupService(store, db);
    await addLunch();
    await backup.upload();
    const old: Partial<Snapshot> = { ...store.rows.get(today())!, version: 2 };
    delete old.recurring;
    store.rows.set('2026-01-01', old as Snapshot);
    await addNetflixPaid();

    await backup.restore('2026-01-01');

    expect(await db.recurring.count()).toBe(0);
    expect(await db.movements.count()).toBe(1);
  });

  it('keeps the phone debt when restoring a backup from before the debt screen', async () => {
    const store = memoryStore();
    const backup = createBackupService(store, db);
    await addLunch();
    await backup.upload();
    const old: Partial<Snapshot> = { ...store.rows.get(today())!, version: 3 };
    delete old.debts;
    delete old.plannedPayments;
    delete old.balanceAdjustments;
    store.rows.set('2026-01-01', old as Snapshot);
    await changeDebt();
    const before = await contents();

    await backup.restore('2026-01-01');

    const after = await contents();
    expect(after.debts).toEqual(before.debts);
    expect(after.plannedPayments).toEqual(before.plannedPayments);
    expect(after.balanceAdjustments).toEqual(before.balanceAdjustments);
  });

  it('groups a burst of changes into one upload', async () => {
    const store = memoryStore();
    const backup = createBackupService(store, db, 10);
    await addLunch();

    backup.schedule();
    backup.schedule();
    backup.schedule();

    await vi.waitFor(() => expect(store.put).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(store.put).toHaveBeenCalledTimes(1);
  });

  it('swallows a failed scheduled upload so it can be retried later', async () => {
    const store = memoryStore();
    store.put = vi.fn().mockRejectedValue(new Error('offline'));
    const backup = createBackupService(store, db, 10);
    await addLunch();

    backup.schedule();

    await vi.waitFor(() => expect(store.put).toHaveBeenCalledTimes(1));
  });
});
