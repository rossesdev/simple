import { type BalanceDelta, balanceEffect, reverseBalanceEffect } from '../domain/balance';
import type { Movement } from '../domain/types';
import {
  type MovementFieldErrors,
  type MovementInput,
  validateMovementInput,
} from '../domain/validation';
import { type AppDatabase, db as defaultDb } from './db';

export interface MovementRepository {
  /** Saves new movements in one transaction (one sentence can hold several). Returns their ids. */
  createMany(inputs: readonly unknown[], rawText?: string): Promise<number[]>;
  /** Keeps the original `date` and `createdAt`; only `updatedAt` changes. */
  update(id: number, input: unknown): Promise<void>;
  /** Soft delete: hidden and excluded from every balance. Recurring payments can't be deleted. */
  disable(id: number): Promise<void>;
  /** Saves the expense that pays one period of a recurring purchase. Refuses a second payment. */
  createPayment(input: unknown, link: { recurringId: number; period: string }): Promise<number>;
}

export class InvalidMovementError extends Error {
  constructor(readonly errors: MovementFieldErrors) {
    super(`Invalid movement: ${Object.keys(errors).join(', ')}`);
    this.name = 'InvalidMovementError';
  }
}

export function createMovementRepository(db: AppDatabase = defaultDb): MovementRepository {
  async function applyDeltas(deltas: readonly BalanceDelta[]): Promise<void> {
    for (const { accountId, delta } of deltas) {
      const changed = await db.accounts
        .where('id')
        .equals(accountId)
        .modify((account) => {
          account.balance += delta;
        });
      if (changed !== 1) throw new Error(`Unknown account: ${accountId}`);
    }
  }

  async function getActive(id: number): Promise<Movement> {
    const movement = await db.movements.get(id);
    if (!movement || movement.disabled) throw new Error(`Movement ${id} not found`);
    return movement;
  }

  return {
    async createMany(inputs, rawText) {
      const now = new Date();
      const valid = inputs.map((input) => validOrThrow(input, { isNew: true, now }));
      return db.transaction('rw', db.movements, db.accounts, async () => {
        const ids: number[] = [];
        for (const input of valid) {
          const movement: Movement = {
            ...input,
            ...(rawText ? { rawText } : {}),
            disabled: false,
            createdAt: now.getTime(),
            updatedAt: now.getTime(),
          };
          // `++id` is auto-increment, so add() always returns the new number.
          ids.push((await db.movements.add(movement)) as number);
          await applyDeltas(balanceEffect(movement));
        }
        return ids;
      });
    },

    async update(id, input) {
      const valid = validOrThrow(input, { isNew: false });
      await db.transaction('rw', db.movements, db.accounts, async () => {
        const previous = await getActive(id);
        const next: Movement = {
          ...previous,
          ...valid,
          date: previous.date,
          createdAt: previous.createdAt,
          updatedAt: Date.now(),
        };
        // A transfer edited into an expense or income must lose its old destination.
        if (!valid.toAccountId) delete next.toAccountId;
        if (!valid.installments) delete next.installments;
        await applyDeltas([...reverseBalanceEffect(previous), ...balanceEffect(next)]);
        await db.movements.put(next);
      });
    },

    async disable(id) {
      await db.transaction('rw', db.movements, db.accounts, async () => {
        const movement = await getActive(id);
        if (movement.recurringId !== undefined) {
          throw new Error(`Movement ${id} pays a recurring purchase and can't be deleted`);
        }
        await applyDeltas(reverseBalanceEffect(movement));
        await db.movements.update(id, { disabled: true, updatedAt: Date.now() });
      });
    },

    async createPayment(input, { recurringId, period }) {
      const now = new Date();
      const valid = validOrThrow(input, { isNew: true, now });
      return db.transaction('rw', db.movements, db.accounts, db.recurring, async () => {
        const recurring = await db.recurring.get(recurringId);
        if (!recurring || recurring.disabled) throw new Error(`Recurring ${recurringId} not found`);
        // Guards a double tap: the same period is paid only once.
        const isPaid = await db.movements
          .where('recurringId')
          .equals(recurringId)
          .filter((m) => m.period === period && !m.disabled)
          .count();
        if (isPaid > 0) throw new Error(`Recurring ${recurringId} is already paid for ${period}`);
        const movement: Movement = {
          ...valid,
          recurringId,
          period,
          disabled: false,
          createdAt: now.getTime(),
          updatedAt: now.getTime(),
        };
        const id = (await db.movements.add(movement)) as number;
        await applyDeltas(balanceEffect(movement));
        return id;
      });
    },
  };
}

function validOrThrow(input: unknown, options: { isNew: boolean; now?: Date }): MovementInput {
  const result = validateMovementInput(input, options);
  if (!result.success) throw new InvalidMovementError(result.errors);
  return result.data;
}

export const movementRepository = createMovementRepository();
