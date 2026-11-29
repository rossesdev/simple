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
}> {
  return {
    movements: await db.movements.toArray(),
    accounts: await db.accounts.toArray(),
    recurring: await db.recurring.toArray(),
  };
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

    store.rows.set('2026-01-01', { ...good, accounts: good.accounts.slice(1) });
    await expect(backup.restore('2026-01-01')).rejects.toThrow();
    store.rows.set('2026-01-02', { ...good, version: db.verno + 1 });
    await expect(backup.restore('2026-01-02')).rejects.toThrow(/newer/);
    await expect(backup.restore('2026-01-03')).rejects.toThrow();

    expect(await contents()).toEqual(before);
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
