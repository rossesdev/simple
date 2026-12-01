import { describe, expect, it } from 'vitest';

import {
  dueLabel,
  firstPeriod,
  parseRecurringModelResponse,
  paymentDraft,
  recurringStatus,
  validateRecurringInput,
} from './recurring';
import type { Movement, Recurring } from './types';

const now = new Date(2026, 1, 10, 12, 0); // 2026-02-10

function recurring(changes: Partial<Recurring> = {}): Recurring {
  return {
    id: 1,
    name: 'Netflix',
    amount: 45000,
    category: 'subscriptions',
    accountId: 'nequi',
    frequency: 'monthly',
    dueDay: 15,
    startPeriod: '2026-02',
    disabled: false,
    createdAt: 0,
    updatedAt: 0,
    ...changes,
  };
}

function payment(recurringId: number, period: string, changes: Partial<Movement> = {}): Movement {
  return {
    id: 100,
    type: 'expense',
    amount: 45000,
    category: 'subscriptions',
    accountId: 'nequi',
    description: 'Netflix',
    date: '2026-02-10',
    recurringId,
    period,
    disabled: false,
    createdAt: 0,
    updatedAt: 0,
    ...changes,
  };
}

describe('recurringStatus', () => {
  it('uses the last day of a short month', () => {
    const { pending } = recurringStatus([recurring({ dueDay: 31 })], [], now);
    expect(pending.map((p) => [p.dueDate, p.daysLeft])).toEqual([['2026-02-28', 18]]);
  });

  it('carries unpaid months over, oldest first, and skips paid ones', () => {
    const { pending, paid } = recurringStatus(
      [recurring({ startPeriod: '2025-11', dueDay: 5 }), recurring({ id: 2, dueDay: 1 })],
      [payment(1, '2025-12')],
      now,
    );
    expect(pending.map((p) => [p.recurring.id, p.period, p.daysLeft])).toEqual([
      [1, '2025-11', -97],
      [1, '2026-01', -36],
      [2, '2026-02', -9],
      [1, '2026-02', -5],
    ]);
    expect(paid).toEqual([]);
  });

  it('lists as paid only the current period, and ignores deleted purchases and payments', () => {
    const { pending, paid } = recurringStatus(
      [recurring(), recurring({ id: 2, disabled: true })],
      [payment(1, '2026-02'), payment(2, '2026-02'), payment(1, '2026-01', { disabled: true })],
      now,
    );
    expect(pending).toEqual([]);
    expect(paid.map((p) => p.recurring.id)).toEqual([1]);
  });

  it('shows a purchase that starts next month as pending', () => {
    const { pending } = recurringStatus(
      [recurring({ startPeriod: '2026-03', dueDay: 1 })],
      [],
      now,
    );
    expect(pending.map((p) => [p.period, p.daysLeft])).toEqual([['2026-03', 19]]);
  });

  it('crosses the year boundary', () => {
    const { pending } = recurringStatus(
      [recurring({ startPeriod: '2025-12' })],
      [],
      new Date(2026, 0, 2),
    );
    expect(pending.map((p) => p.period)).toEqual(['2025-12', '2026-01']);
  });
});

describe('paymentDraft', () => {
  it('is an expense dated today, naming an old month', () => {
    expect(paymentDraft(recurring(), '2026-02', now)).toEqual({
      type: 'expense',
      amount: 45000,
      category: 'subscriptions',
      accountId: 'nequi',
      description: 'Netflix',
      date: '2026-02-10',
    });
    expect(paymentDraft(recurring(), '2026-01', now).description).toBe('Netflix (Enero 2026)');
  });
});

describe('validateRecurringInput', () => {
  const valid = {
    name: ' Netflix ',
    amount: 45000,
    category: 'subscriptions',
    accountId: 'nequi',
    dueDay: 15,
  };

  it('accepts and trims a valid input', () => {
    expect(validateRecurringInput(valid)).toEqual({
      success: true,
      data: { ...valid, name: 'Netflix', description: '' },
    });
  });

  it('reports each bad field', () => {
    const result = validateRecurringInput({
      name: '',
      amount: 0,
      category: 'salary',
      accountId: 'x',
      dueDay: 32,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(Object.keys(result.errors).sort()).toEqual([
        'accountId',
        'amount',
        'category',
        'dueDay',
        'name',
      ]);
    }
    expect(validateRecurringInput({ ...valid, dueDay: null }).success).toBe(false);
    expect(validateRecurringInput({ ...valid, description: 'x'.repeat(201) }).success).toBe(false);
  });
});

describe('parseRecurringModelResponse', () => {
  it('keeps the shape and rejects anything else', () => {
    const json = {
      name: 'Netflix',
      amount: 45000,
      category: 'subscriptions',
      accountId: 'nequi',
      dueDay: null,
    };
    expect(parseRecurringModelResponse(json)).toEqual({ ...json, description: '' });
    expect(parseRecurringModelResponse({ name: 'Netflix' })).toBeNull();
  });
});

describe('dueLabel', () => {
  it('says when it is due', () => {
    expect([-2, -1, 0, 1, 5].map(dueLabel)).toEqual([
      'Venció hace 2 días',
      'Venció hace 1 día',
      'Vence hoy',
      'Vence mañana',
      'Vence en 5 días',
    ]);
  });
});

describe('firstPeriod', () => {
  it('starts next month when the due day already passed', () => {
    expect(firstPeriod('monthly', 10, now)).toBe('2026-02');
    expect(firstPeriod('monthly', 9, now)).toBe('2026-03');
    expect(firstPeriod('monthly', 31, new Date(2026, 11, 31))).toBe('2026-12');
    expect(firstPeriod('monthly', 30, new Date(2026, 11, 31))).toBe('2027-01');
  });
});
