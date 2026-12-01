import { useLiveQuery } from 'dexie-react-hooks';

import { db } from '../db/db';
import { debtView, type DebtView } from '../domain/debt';

/** The mortgage and its projection; re-renders on every DB change. undefined while loading, null with no debt. */
export function useDebt(): DebtView | null | undefined {
  return useLiveQuery(async () => {
    const debt = await db.debts.toCollection().first();
    if (!debt?.id) return null;
    const [movements, planned] = await Promise.all([
      db.movements.where('category').equals('debts').toArray(),
      db.plannedPayments.where('debtId').equals(debt.id).toArray(),
    ]);
    // Computed against today on every DB change; a day change shows up on the next one or reopen.
    return debtView(debt, movements, planned);
  });
}
