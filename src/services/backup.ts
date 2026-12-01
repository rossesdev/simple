import { db as defaultDb, type AppDatabase } from '../db/db';
import { parseSnapshot, type Snapshot } from '../domain/backup';
import { today } from '../domain/dateRule';

/** Where snapshots live: one per day (`YYYY-MM-DD`, local date), the same day overwritten. */
export interface BackupStore {
  put(date: string, snapshot: Snapshot): Promise<void>;
  /** Dates with a backup, newest first. */
  list(): Promise<string[]>;
  get(date: string): Promise<unknown>;
}

export interface BackupService {
  /** Uploads today's snapshot. Returns false, without uploading, when there are no movements. */
  upload(): Promise<boolean>;
  list(): Promise<string[]>;
  /** Replaces the phone's data with the backup of `date`. Settings are kept, and so is the debt when the backup predates it. */
  restore(date: string): Promise<void>;
  /** Uploads `delayMs` after the last call, so a burst of changes is one upload. */
  schedule(): void;
}

export function createBackupService(
  store: BackupStore,
  db: AppDatabase = defaultDb,
  delayMs = 5000,
): BackupService {
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function exportSnapshot(): Promise<Snapshot> {
    // One read transaction, so movements and balances come from the same moment.
    return db.transaction('r', db.tables, async () => ({
      version: db.verno,
      exportedAt: new Date().toISOString(),
      movements: await db.movements.toArray(),
      accounts: await db.accounts.toArray(),
      recurring: await db.recurring.toArray(),
      debts: await db.debts.toArray(),
      plannedPayments: await db.plannedPayments.toArray(),
      balanceAdjustments: await db.balanceAdjustments.toArray(),
    }));
  }

  async function upload(): Promise<boolean> {
    const snapshot = await exportSnapshot();
    // An empty phone (site data wiped) must never overwrite today's backup.
    if (snapshot.movements.length === 0) return false;
    await store.put(today(), snapshot);
    return true;
  }

  return {
    upload,

    list: () => store.list(),

    async restore(date) {
      // Validated before the transaction: a bad backup leaves the phone untouched.
      const snapshot = parseSnapshot(await store.get(date), db.verno);
      await db.transaction('rw', db.tables, async () => {
        await db.movements.clear();
        await db.accounts.clear();
        await db.recurring.clear();
        await db.movements.bulkAdd(snapshot.movements);
        await db.accounts.bulkAdd(snapshot.accounts);
        await db.recurring.bulkAdd(snapshot.recurring);
        // An older backup has no debt: keep the phone's rather than leave the screen empty.
        if (snapshot.debts && snapshot.plannedPayments && snapshot.balanceAdjustments) {
          await db.debts.clear();
          await db.plannedPayments.clear();
          await db.balanceAdjustments.clear();
          await db.debts.bulkAdd(snapshot.debts);
          await db.plannedPayments.bulkAdd(snapshot.plannedPayments);
          await db.balanceAdjustments.bulkAdd(snapshot.balanceAdjustments);
        }
      });
    },

    schedule() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // A failed upload (offline, server down) is retried on the next app open or `online` event.
        upload().catch(() => {});
      }, delayMs);
    },
  };
}
