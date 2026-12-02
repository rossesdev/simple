import 'fake-indexeddb/auto';

import { Dexie } from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_DEBT, DEFAULT_PLANNED_EXTRAS } from '../domain/debt';
import { AppDatabase } from './db';

let testNumber = 0;
const opened: Dexie[] = [];

function track<T extends Dexie>(db: T): T {
  opened.push(db);
  return db;
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((db) => db.delete()));
});

/** The schema phones had before the debt tables (version 3). */
async function createV3Database(name: string): Promise<void> {
  const old = new Dexie(name);
  old.version(3).stores({
    movements: '++id, date, type, category, accountId, recurringId',
    accounts: 'id',
    settings: 'key',
    recurring: '++id',
  });
  await old.table('accounts').add({ id: 'nequi', name: 'Nequi', balance: 5000 });
  old.close();
}

describe('AppDatabase debt seed', () => {
  it('loads the mortgage and its plan in a new database', async () => {
    const db = track(new AppDatabase(`db-test-${++testNumber}`));
    const [debt] = await db.debts.toArray();
    expect(debt).toMatchObject(DEFAULT_DEBT);
    const planned = await db.plannedPayments.where({ debtId: debt?.id }).toArray();
    expect(Object.fromEntries(planned.map((p) => [p.period, p.extraAmount]))).toEqual(
      DEFAULT_PLANNED_EXTRAS,
    );
    expect(await db.accounts.count()).toBe(6);
  });

  it('loads the mortgage when upgrading an existing database, keeping its data', async () => {
    const name = `db-test-${++testNumber}`;
    await createV3Database(name);
    const db = track(new AppDatabase(name));
    expect(await db.debts.count()).toBe(1);
    expect(await db.plannedPayments.count()).toBe(Object.keys(DEFAULT_PLANNED_EXTRAS).length);
    expect(await db.accounts.toArray()).toEqual([
      { id: 'nequi', name: 'Nequi', balance: 5000 },
      { id: 'tarjeta_credito', name: 'Tarjeta de crédito', balance: 0 },
    ]);
  });

  it('upserts a planned extra by debt and period', async () => {
    const db = track(new AppDatabase(`db-test-${++testNumber}`));
    const [debt] = await db.debts.toArray();
    await db.plannedPayments.put({ debtId: debt?.id ?? 0, period: '2027-02', extraAmount: 1 });
    expect(await db.plannedPayments.get([debt?.id ?? 0, '2027-02'])).toMatchObject({
      extraAmount: 1,
    });
    expect(await db.plannedPayments.count()).toBe(Object.keys(DEFAULT_PLANNED_EXTRAS).length);
  });
});
