import { Dexie, type EntityTable, type Table, type Transaction } from 'dexie';

import { ACCOUNT_IDS, ACCOUNT_NAMES } from '../domain/accounts';
import { DEFAULT_DEBT, DEFAULT_PLANNED_EXTRAS } from '../domain/debt';
import type {
  Account,
  BalanceAdjustment,
  Debt,
  Movement,
  PlannedPayment,
  Recurring,
  Setting,
} from '../domain/types';

/** Loads the mortgage and its payment plan, so the Debt screen works without setup. */
async function seedDebt(tx: Transaction): Promise<void> {
  const now = Date.now();
  const debtId = (await tx
    .table<Debt, number>('debts')
    .add({ ...DEFAULT_DEBT, createdAt: now, updatedAt: now })) as number;
  await tx.table<PlannedPayment>('plannedPayments').bulkAdd(
    Object.entries(DEFAULT_PLANNED_EXTRAS).map(([period, extraAmount]) => ({
      debtId,
      period,
      extraAmount,
    })),
  );
}

export class AppDatabase extends Dexie {
  movements!: EntityTable<Movement, 'id'>;
  accounts!: EntityTable<Account, 'id'>;
  settings!: EntityTable<Setting, 'key'>;
  recurring!: EntityTable<Recurring, 'id'>;
  debts!: EntityTable<Debt, 'id'>;
  plannedPayments!: Table<PlannedPayment, [number, string]>;
  balanceAdjustments!: EntityTable<BalanceAdjustment, 'id'>;

  constructor(name = 'simple-track') {
    super(name);
    // Schema changes go through a new db.version(n) with a migration, never by editing this one.
    // `disabled` is not indexed: IndexedDB cannot index booleans, so it is filtered in memory.
    this.version(1).stores({
      movements: '++id, date, type, category, accountId',
      accounts: 'id',
      settings: 'key',
    });
    // The app moved from Gemini to Groq: the old key is useless, don't keep it around.
    this.version(2)
      .stores({})
      .upgrade((tx) => tx.table('settings').delete('geminiApiKey'));
    // Recurring purchases; a payment is a movement linked by `recurringId` + `period`.
    this.version(3).stores({
      movements: '++id, date, type, category, accountId, recurringId',
      recurring: '++id',
    });
    // Mortgage simulator. Payments are 'debts' expenses, so movements don't change.
    // One planned extra per debt and period: the compound key makes put() an upsert.
    this.version(4)
      .stores({
        debts: '++id',
        plannedPayments: '[debtId+period], debtId',
        balanceAdjustments: '++id, debtId, date',
      })
      // populate only runs on a new database; existing phones get the mortgage here.
      .upgrade(async (tx) => {
        if ((await tx.table('debts').count()) === 0) await seedDebt(tx);
      });
    // Credit card payment method: existing phones get its account row (populate covers new ones).
    this.version(5)
      .stores({})
      .upgrade(async (tx) => {
        const accounts = tx.table<Account, string>('accounts');
        if (!(await accounts.get('tarjeta_credito'))) {
          await accounts.add({
            id: 'tarjeta_credito',
            name: ACCOUNT_NAMES.tarjeta_credito,
            balance: 0,
          });
        }
      });

    // Runs once, when the database is first created.
    this.on('populate', async (tx) => {
      await tx
        .table<Account, string>('accounts')
        .bulkAdd(ACCOUNT_IDS.map((id) => ({ id, name: ACCOUNT_NAMES[id], balance: 0 })));
      await seedDebt(tx);
    });
  }
}

export const db = new AppDatabase();
