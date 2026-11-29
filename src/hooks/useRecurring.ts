import { useLiveQuery } from 'dexie-react-hooks';

import { db } from '../db/db';
import { type RecurringStatus, recurringStatus } from '../domain/recurring';

/** Pending and paid recurring purchases; re-renders on every DB change. undefined while loading. */
export function useRecurring(): RecurringStatus | undefined {
  return useLiveQuery(async () => {
    const [recurrings, payments] = await Promise.all([
      db.recurring.toArray(),
      // Only movements with a recurringId are in this index.
      db.movements.where('recurringId').above(0).toArray(),
    ]);
    // Computed against today on every DB change; a day change shows up on the next one or reopen.
    return recurringStatus(recurrings, payments);
  });
}
