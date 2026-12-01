import { describe, expect, it } from 'vitest';

import {
  type DebtParams,
  DEFAULT_DEBT,
  DEFAULT_PLANNED_EXTRAS,
  debtSettingsText,
  debtView,
  lastCutoffDate,
  periodsForSameExtra,
  monthlyRate,
  nextPeriod,
  parseDebtSettings,
  periodOf,
  projectDebt,
  realPaymentsByPeriod,
} from './debt';
import type { Debt, Movement } from './types';

const {
  anchorBalance,
  annualRateEA,
  monthlyPayment,
  fixedExtra,
  lifeInsuranceRate,
  fixedInsurance,
} = DEFAULT_DEBT;
const loan: DebtParams = {
  anchorBalance,
  startPeriod: '2026-12',
  annualRateEA,
  monthlyPayment,
  fixedExtra,
  lifeInsuranceRate,
  fixedInsurance,
};
const extras = DEFAULT_PLANNED_EXTRAS;

function movement(changes: Partial<Movement>): Movement {
  return {
    id: 1,
    type: 'expense',
    amount: 1_000_000,
    category: 'debts',
    accountId: 'nequi',
    description: 'Crédito',
    date: '2026-12-01',
    disabled: false,
    createdAt: 0,
    updatedAt: 0,
    ...changes,
  };
}

describe('periods', () => {
  it('names a billing period by the month it closes in', () => {
    expect(periodOf('2026-12-17', 17)).toBe('2026-12');
    expect(periodOf('2026-11-18', 17)).toBe('2026-12');
    expect(periodOf('2026-12-18', 17)).toBe('2027-01');
    expect(nextPeriod('2026-12')).toBe('2027-01');
  });

  it('finds the latest period close on or before a date', () => {
    expect(lastCutoffDate('2026-12-01', 17)).toBe('2026-11-17');
    expect(lastCutoffDate('2026-12-17', 17)).toBe('2026-12-17');
    expect(lastCutoffDate('2027-01-05', 17)).toBe('2026-12-17');
    expect(lastCutoffDate('2027-03-01', 31)).toBe('2027-02-28');
  });

  it('turns 11,30 % E.A. into about 0,896 % a month', () => {
    expect(monthlyRate(0.113)).toBeCloseTo(0.00896, 5);
  });
});

describe('realPaymentsByPeriod', () => {
  it('sums active debt expenses per billing period', () => {
    const movements = [
      movement({ date: '2026-12-01' }),
      movement({ date: '2026-12-10', amount: 3_000_000 }),
      movement({ date: '2026-12-20' }),
      movement({ date: '2026-12-02', disabled: true }),
      movement({ date: '2026-12-02', category: 'housing' }),
      movement({ date: '2026-12-02', type: 'income', category: 'other' }),
    ];
    expect(realPaymentsByPeriod(movements, 17)).toEqual({
      '2026-12': 4_000_000,
      '2027-01': 1_000_000,
    });
  });
});

describe('projectDebt', () => {
  it('matches the bank statement of Nov 2026 within the interest gap', () => {
    const { rows } = projectDebt(
      { ...loan, anchorBalance: 59_126_596.5, startPeriod: '2026-11' },
      { '2026-11': 1_000_000 },
      {},
      '2026-12',
    );
    const [row] = rows;
    expect(row?.source).toBe('real');
    expect(row?.insurance).toBeCloseTo(13_203 + 35_242, -2);
    // The bank charged 0,892 % instead of 0,896 %: about $2.000 less to capital in the app.
    // Compared with balance − capital (58.702.710,22, the seeded anchor): the printed new
    // balance, 58.751.062,22, also carries next month's insurance.
    expect(Math.abs((row?.toCapital ?? 0) - 423_886.28)).toBeLessThan(3_000);
    expect(Math.abs((row?.endBalance ?? 0) - (59_126_596.5 - 423_886.28))).toBeLessThan(3_000);
  });

  it('pays off the full plan in Oct 2027', () => {
    const projection = projectDebt(loan, { '2026-12': 1_000_000 }, extras, '2026-12');
    expect(projection.payoffPeriod).toBe('2027-10');
    expect(projection.rows.at(-1)?.payment).toBeCloseTo(4_758_843, -1);
    expect(projection.growing).toBe(false);
    expect(projection.rows.at(-1)?.endBalance).toBe(0);
  });

  it('keeps the rest of the current month plan after an early payment', () => {
    const [december] = projectDebt(loan, { '2026-12': 1_000_000 }, extras, '2026-12').rows;
    expect(december).toMatchObject({ source: 'plan', payment: 4_000_000 });
  });

  it('uses what was paid once it reaches the plan', () => {
    const [december] = projectDebt(loan, { '2026-12': 4_500_000 }, extras, '2026-12').rows;
    expect(december).toMatchObject({ source: 'real', payment: 4_500_000 });
  });

  it('counts a past period with no payment as 0 and flags growth', () => {
    const projection = projectDebt(loan, {}, extras, '2027-01');
    expect(projection.rows[0]).toMatchObject({ source: 'real', payment: 0 });
    expect(projection.growing).toBe(true);
  });

  it('stops after 360 months when the plan never pays off', () => {
    const projection = projectDebt(
      { ...loan, monthlyPayment: 0, fixedExtra: 0 },
      {},
      {},
      '2026-12',
    );
    expect(projection.rows).toHaveLength(360);
    expect(projection.payoffPeriod).toBeNull();
  });
});

describe('debtView', () => {
  const debt: Debt = { ...DEFAULT_DEBT, id: 1, createdAt: 0, updatedAt: 0 };
  const planned = Object.entries(DEFAULT_PLANNED_EXTRAS).map(([period, extraAmount]) => ({
    debtId: 1,
    period,
    extraAmount,
  }));

  it('starts after the anchor period and uses debt payments as real', () => {
    const now = new Date(2027, 0, 5); // period 2027-01
    const view = debtView(
      debt,
      [movement({ date: '2026-12-01', amount: 4_000_000 })],
      planned,
      now,
    );
    expect(view.currentPeriod).toBe('2027-01');
    expect(view.projection.rows[0]).toMatchObject({
      period: '2026-12',
      source: 'real',
      payment: 4_000_000,
    });
    expect(view.currentBalance).toBe(view.projection.rows[0]?.endBalance);
    expect(view.monthsLeft).toBe(view.projection.rows.length - 1);
    expect(view.interestPaid).toBe(view.projection.rows[0]?.interest);
    expect(view.interestPaid + view.interestPending).toBeCloseTo(view.projection.totalInterest, 2);
    expect(view.insurancePaid + view.insurancePending).toBeCloseTo(
      view.projection.totalInsurance,
      2,
    );
    expect(view.progress).toBeCloseTo(1 - view.currentBalance / DEFAULT_DEBT.anchorBalance, 6);
  });

  it('shows the anchor balance during the first period', () => {
    const view = debtView(debt, [], planned, new Date(2026, 11, 1));
    expect(view.currentBalance).toBe(DEFAULT_DEBT.anchorBalance);
    expect(view).toMatchObject({ progress: 0, monthsLeft: 11, interestPaid: 0 });
  });

  it('shows 0 once the debt is paid off', () => {
    expect(debtView(debt, [], planned, new Date(2026, 11, 1)).projection.payoffPeriod).toBe(
      '2027-10',
    );
    const paid = debtView(
      { ...debt, anchorBalance: 100 },
      [movement({ date: '2026-12-01' })],
      [],
      new Date(2027, 2, 1),
    );
    expect(paid.currentBalance).toBe(0);
  });
});

describe('periodsForSameExtra', () => {
  const debt: Debt = { ...DEFAULT_DEBT, id: 1, createdAt: 0, updatedAt: 0 };
  const planned = Object.entries(DEFAULT_PLANNED_EXTRAS).map(([period, extraAmount]) => ({
    debtId: 1,
    period,
    extraAmount,
  }));
  const view = debtView(debt, [], planned, new Date(2026, 11, 1));

  it('covers from the chosen month until the payoff that amount reaches', () => {
    const periods = periodsForSameExtra(view, '2027-03', 1_000_000);
    expect(periods[0]).toBe('2027-03');
    // A smaller extra pays off later than the default plan (Oct 2027).
    expect(periods.at(-1)! > '2027-10').toBe(true);
    const plan = Object.fromEntries(
      Object.entries(view.plannedExtra).filter(([p]) => p < '2027-03'),
    );
    for (const p of periods) plan[p] = 1_000_000;
    const after = debtView(
      debt,
      [],
      Object.entries(plan).map(([period, extraAmount]) => ({ debtId: 1, period, extraAmount })),
      new Date(2026, 11, 1),
    );
    expect(after.projection.payoffPeriod).toBe(periods.at(-1));
  });

  it('is empty for no extra', () => {
    expect(periodsForSameExtra(view, '2027-03', 0)).toEqual([]);
  });
});

describe('debt settings form', () => {
  it('shows the terms as typed text and reads them back unchanged', () => {
    const text = debtSettingsText(DEFAULT_DEBT);
    expect(text).toMatchObject({
      annualRateEA: '11,3',
      monthlyPayment: '940.000',
      lifeInsuranceRate: '0,02213',
      fixedInsurance: '35.242',
      cutoffDay: '17',
    });
    expect(parseDebtSettings(text)).toEqual({
      success: true,
      data: {
        name: DEFAULT_DEBT.name,
        annualRateEA: 0.113,
        monthlyPayment: 940_000,
        fixedExtra: 60_000,
        lifeInsuranceRate: 0.0002213,
        fixedInsurance: 35_242,
        cutoffDay: 17,
      },
    });
  });

  it('accepts a dot as decimal separator and empty optional amounts', () => {
    const text = { ...debtSettingsText(DEFAULT_DEBT), annualRateEA: '11.30', fixedExtra: '' };
    expect(parseDebtSettings(text)).toMatchObject({
      success: true,
      data: { annualRateEA: 0.113, fixedExtra: 0 },
    });
  });

  it('reports each bad field', () => {
    const result = parseDebtSettings({
      ...debtSettingsText(DEFAULT_DEBT),
      name: ' ',
      annualRateEA: '11,3,0',
      monthlyPayment: '',
      cutoffDay: '32',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(Object.keys(result.errors).sort()).toEqual([
        'annualRateEA',
        'cutoffDay',
        'monthlyPayment',
        'name',
      ]);
    }
  });
});
