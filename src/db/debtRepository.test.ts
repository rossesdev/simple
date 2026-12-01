import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AppDatabase } from './db';
import { createDebtRepository, type DebtRepository } from './debtRepository';

let db: AppDatabase;
let repository: DebtRepository;
let debtId: number;
let testNumber = 0;

beforeEach(async () => {
  db = new AppDatabase(`debt-repo-test-${++testNumber}`);
  repository = createDebtRepository(db);
  debtId = (await db.debts.toCollection().first())?.id ?? 0;
});

afterEach(async () => {
  await db.delete();
});

async function plan(): Promise<Record<string, number>> {
  const rows = await db.plannedPayments.where({ debtId }).toArray();
  return Object.fromEntries(rows.map((p) => [p.period, p.extraAmount]));
}

describe('debtRepository', () => {
  it('sets and removes the extra of one period', async () => {
    await repository.setPlannedExtra(debtId, '2027-02', 5_000_000);
    expect((await plan())['2027-02']).toBe(5_000_000);
    await repository.setPlannedExtra(debtId, '2027-02', 0);
    expect(await plan()).not.toHaveProperty('2027-02');
  });

  it('replaces every extra from a period on, keeping earlier ones', async () => {
    await repository.replacePlannedExtrasFrom(debtId, '2027-03', ['2027-03', '2027-04'], 1);
    const after = await plan();
    expect(after['2027-02']).toBe(11_000_000);
    expect(Object.entries(after).filter(([p]) => p >= '2027-03')).toEqual([
      ['2027-03', 1],
      ['2027-04', 1],
    ]);
  });

  it('removes every extra from a period on with 0', async () => {
    await repository.replacePlannedExtrasFrom(debtId, '2027-03', [], 0);
    expect(Object.keys(await plan())).toEqual(['2026-12', '2027-01', '2027-02']);
  });

  it('rejects negative, fractional or badly formed input', async () => {
    await expect(repository.setPlannedExtra(debtId, '2027-02', -1)).rejects.toThrow();
    await expect(repository.setPlannedExtra(debtId, '2027-02', 1.5)).rejects.toThrow();
    await expect(repository.setPlannedExtra(debtId, '2027-13', 1)).rejects.toThrow();
    await expect(
      repository.replacePlannedExtrasFrom(debtId, '2027-03', ['2027-02'], 1),
    ).rejects.toThrow();
  });

  it('records a statement balance and moves the anchor to it', async () => {
    await repository.adjustBalance(debtId, '2026-12-17', 54_000_000);
    expect(await db.debts.get(debtId)).toMatchObject({
      anchorBalance: 54_000_000,
      anchorDate: '2026-12-17',
    });
    expect(await db.balanceAdjustments.where({ debtId }).toArray()).toMatchObject([
      { date: '2026-12-17', balance: 54_000_000 },
    ]);
  });

  it('rejects a bad balance or an unknown debt without recording anything', async () => {
    await expect(repository.adjustBalance(debtId, '2026-12-17', -1)).rejects.toThrow();
    await expect(repository.adjustBalance(999, '2026-12-17', 1)).rejects.toThrow();
    expect(await db.balanceAdjustments.count()).toBe(0);
  });

  it('saves the loan terms and rejects invalid ones', async () => {
    const settings = {
      name: 'Hipoteca',
      annualRateEA: 0.12,
      monthlyPayment: 950_000,
      fixedExtra: 0,
      lifeInsuranceRate: 0.0002,
      fixedInsurance: 30_000,
      cutoffDay: 15,
    };
    await repository.updateSettings(debtId, settings);
    expect(await db.debts.get(debtId)).toMatchObject({ ...settings, anchorDate: '2026-11-17' });
    await expect(
      repository.updateSettings(debtId, { ...settings, cutoffDay: 0 }),
    ).rejects.toThrow();
    await expect(repository.updateSettings(999, settings)).rejects.toThrow();
  });
});
