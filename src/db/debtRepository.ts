import Dexie from 'dexie';

import { debtSettingsSchema } from '../domain/debt';
import { type AppDatabase, db as defaultDb } from './db';

export interface DebtRepository {
  /** Planned extra for one period; 0 removes it. */
  setPlannedExtra(debtId: number, period: string, amount: number): Promise<void>;
  /** Replaces every planned extra from `from` on with `amount` in `periods` (all >= `from`). */
  replacePlannedExtrasFrom(
    debtId: number,
    from: string,
    periods: string[],
    amount: number,
  ): Promise<void>;
  /** Records a statement balance and makes it the anchor the projection starts from. */
  adjustBalance(debtId: number, date: string, balance: number, now?: Date): Promise<void>;
  /** Saves the loan terms from the setup form. The balance and plan are untouched. */
  updateSettings(debtId: number, settings: unknown): Promise<void>;
}

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

function checkExtra(periods: string[], amount: number): void {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Extra must be an integer >= 0');
  const bad = periods.find((p) => !PERIOD.test(p));
  if (bad !== undefined) throw new Error(`Invalid period: ${bad}`);
}

export function createDebtRepository(db: AppDatabase = defaultDb): DebtRepository {
  return {
    async setPlannedExtra(debtId, period, amount) {
      checkExtra([period], amount);
      if (amount === 0) await db.plannedPayments.delete([debtId, period]);
      else await db.plannedPayments.put({ debtId, period, extraAmount: amount });
    },

    async replacePlannedExtrasFrom(debtId, from, periods, amount) {
      checkExtra([from, ...periods], amount);
      if (periods.some((p) => p < from)) throw new Error('Periods must start at `from`');
      await db.transaction('rw', db.plannedPayments, async () => {
        await db.plannedPayments
          .where('[debtId+period]')
          .between([debtId, from], [debtId, Dexie.maxKey], true, true)
          .delete();
        if (amount > 0) {
          await db.plannedPayments.bulkPut(
            periods.map((period) => ({ debtId, period, extraAmount: amount })),
          );
        }
      });
    },

    async adjustBalance(debtId, date, balance, now = new Date()) {
      if (!Number.isFinite(balance) || balance < 0) throw new Error('Balance must be >= 0');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Invalid date: ${date}`);
      await db.transaction('rw', db.debts, db.balanceAdjustments, async () => {
        const changed = await db.debts.update(debtId, {
          anchorBalance: balance,
          anchorDate: date,
          updatedAt: now.getTime(),
        });
        if (changed !== 1) throw new Error(`Debt ${debtId} not found`);
        await db.balanceAdjustments.add({ debtId, date, balance, createdAt: now.getTime() });
      });
    },

    async updateSettings(debtId, settings) {
      const valid = debtSettingsSchema.parse(settings);
      const changed = await db.debts.update(debtId, { ...valid, updatedAt: Date.now() });
      if (changed !== 1) throw new Error(`Debt ${debtId} not found`);
    },
  };
}

export const debtRepository = createDebtRepository();
