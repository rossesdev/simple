import 'fake-indexeddb/auto';

import type { AuthChangeEvent, Session, SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAccountRepository } from '../db/accountRepository';
import { createRecurringRepository } from '../db/recurringRepository';
import { AppDatabase } from '../db/db';
import { createMovementRepository } from '../db/movementRepository';
import { today } from '../domain/dateRule';
import { startAutoBackup } from './autoBackup';
import type { BackupService } from './backup';

type Listener = (event: AuthChangeEvent, session: Session | null) => void;

let db: AppDatabase;
let testNumber = 0;
let emit: Listener;
let backup: { [K in keyof BackupService]: ReturnType<typeof vi.fn> };
let connection: EventTarget;
let stop: () => void;

const session = {} as Session;
const auth = {
  onAuthStateChange: (listener: Listener) => {
    emit = listener;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  },
} as unknown as Pick<SupabaseClient['auth'], 'onAuthStateChange'>;

async function addLunch(): Promise<void> {
  await createMovementRepository(db).createMany([
    {
      type: 'expense',
      amount: 20000,
      category: 'food',
      accountId: 'nequi',
      description: 'Almuerzo',
      date: today(),
    },
  ]);
}

beforeEach(() => {
  db = new AppDatabase(`auto-backup-test-${++testNumber}`);
  backup = {
    upload: vi.fn().mockResolvedValue(true),
    list: vi.fn(),
    restore: vi.fn(),
    schedule: vi.fn(),
  };
  connection = new EventTarget();
  stop = startAutoBackup(auth, backup as unknown as BackupService, db, connection);
});

afterEach(async () => {
  stop();
  await db.delete();
});

describe('startAutoBackup', () => {
  it('does nothing while signed out', async () => {
    emit('INITIAL_SESSION', null);
    await addLunch();
    connection.dispatchEvent(new Event('online'));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(backup.upload).not.toHaveBeenCalled();
    expect(backup.schedule).not.toHaveBeenCalled();
  });

  it('uploads on app open with a saved session and on sign-in', async () => {
    emit('INITIAL_SESSION', session);
    await vi.waitFor(() => expect(backup.upload).toHaveBeenCalledTimes(1));
    emit('SIGNED_IN', session);
    await vi.waitFor(() => expect(backup.upload).toHaveBeenCalledTimes(2));
  });

  it('schedules a backup after movements, balances and recurring purchases change', async () => {
    emit('INITIAL_SESSION', session);
    await addLunch();
    expect(backup.schedule).toHaveBeenCalled();

    backup.schedule.mockClear();
    await createAccountRepository(db).setBalance('ahorros', 1000);
    expect(backup.schedule).toHaveBeenCalled();

    backup.schedule.mockClear();
    await createRecurringRepository(db).create({
      name: 'Netflix',
      amount: 45000,
      category: 'subscriptions',
      accountId: 'nequi',
      dueDay: 15,
    });
    expect(backup.schedule).toHaveBeenCalled();
  });

  it('uploads when the connection comes back', () => {
    emit('INITIAL_SESSION', session);
    backup.upload.mockClear();
    connection.dispatchEvent(new Event('online'));
    expect(backup.upload).toHaveBeenCalledTimes(1);
  });

  it('stops after sign-out and after stop()', async () => {
    emit('SIGNED_IN', session);
    emit('SIGNED_OUT', null);
    await addLunch();
    expect(backup.schedule).not.toHaveBeenCalled();

    emit('SIGNED_IN', session);
    stop();
    await addLunch();
    expect(backup.schedule).not.toHaveBeenCalled();
  });

  it('ignores a failed upload', async () => {
    backup.upload.mockRejectedValue(new Error('offline'));
    emit('INITIAL_SESSION', session);
    connection.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(backup.upload).toHaveBeenCalledTimes(2));
  });
});
