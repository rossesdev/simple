import {
  firstPeriod,
  type RecurringFieldErrors,
  type RecurringInput,
  validateRecurringInput,
} from '../domain/recurring';
import type { Recurring } from '../domain/types';
import { type AppDatabase, db as defaultDb } from './db';

export interface RecurringRepository {
  /** Monthly, due from its next due date on. Returns the new id. */
  create(input: unknown, now?: Date): Promise<number>;
  /** Changes the template only; payments already made are untouched. */
  update(id: number, input: unknown): Promise<void>;
  /** Soft delete: leaves the list, its payments stay in the history. */
  disable(id: number): Promise<void>;
}

export class InvalidRecurringError extends Error {
  constructor(readonly errors: RecurringFieldErrors) {
    super(`Invalid recurring: ${Object.keys(errors).join(', ')}`);
    this.name = 'InvalidRecurringError';
  }
}

function validOrThrow(input: unknown): RecurringInput {
  const result = validateRecurringInput(input);
  if (!result.success) throw new InvalidRecurringError(result.errors);
  return result.data;
}

export function createRecurringRepository(db: AppDatabase = defaultDb): RecurringRepository {
  async function getActive(id: number): Promise<Recurring> {
    const recurring = await db.recurring.get(id);
    if (!recurring || recurring.disabled) throw new Error(`Recurring ${id} not found`);
    return recurring;
  }

  return {
    async create(input, now = new Date()) {
      const valid = validOrThrow(input);
      // `++id` is auto-increment, so add() always returns the new number.
      return (await db.recurring.add({
        ...valid,
        frequency: 'monthly',
        startPeriod: firstPeriod('monthly', valid.dueDay, now),
        disabled: false,
        createdAt: now.getTime(),
        updatedAt: now.getTime(),
      })) as number;
    },

    async update(id, input) {
      const valid = validOrThrow(input);
      await db.transaction('rw', db.recurring, async () => {
        const previous = await getActive(id);
        await db.recurring.put({ ...previous, ...valid, updatedAt: Date.now() });
      });
    },

    async disable(id) {
      await db.transaction('rw', db.recurring, async () => {
        await getActive(id);
        await db.recurring.update(id, { disabled: true, updatedAt: Date.now() });
      });
    },
  };
}

export const recurringRepository = createRecurringRepository();
