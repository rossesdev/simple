import { useLiveQuery } from 'dexie-react-hooks';

import { db } from '../db/db';
import { type CreditCardStatus, creditCardStatus } from '../domain/creditCard';

/** Debt, limit and what to pay by when; re-renders on every DB change. undefined while loading. */
export function useCreditCard(): CreditCardStatus | undefined {
  return useLiveQuery(async () => {
    const account = await db.accounts.get('tarjeta_credito');
    return account && creditCardStatus(await db.movements.toArray(), account);
  });
}
