import { isAccountId } from '../domain/accounts';
import { type AppDatabase, db as defaultDb } from './db';

export interface AccountRepository {
  /** Overwrites the balance (Accounts screen). Movements are not touched. */
  setBalance(id: string, balance: number): Promise<void>;
  /** Credit card limit (COP) and monthly rate (fraction); null clears either. */
  setCreditTerms(creditLimit: number | null, monthlyRate: number | null): Promise<void>;
}

export function createAccountRepository(db: AppDatabase = defaultDb): AccountRepository {
  return {
    async setBalance(id, balance) {
      if (!isAccountId(id)) throw new Error(`Unknown account: ${id}`);
      if (!Number.isSafeInteger(balance)) throw new Error('Balance must be an integer');
      const changed = await db.accounts.update(id, { balance });
      if (changed !== 1) throw new Error(`Account ${id} not found`);
    },
    async setCreditTerms(creditLimit, monthlyRate) {
      if (creditLimit !== null && (!Number.isSafeInteger(creditLimit) || creditLimit <= 0)) {
        throw new Error('Credit limit must be a positive integer');
      }
      if (monthlyRate !== null && !(monthlyRate >= 0 && monthlyRate < 1)) {
        throw new Error('Monthly rate must be a fraction between 0 and 1');
      }
      const changed = await db.accounts.update('tarjeta_credito', {
        // Dexie removes a property updated to undefined.
        creditLimit: creditLimit ?? undefined,
        monthlyRate: monthlyRate ?? undefined,
      });
      if (changed !== 1) throw new Error('Credit card account not found');
    },
  };
}

export const accountRepository = createAccountRepository();
