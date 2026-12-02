import { describe, expect, it } from 'vitest';

import {
  addDays,
  cutoffDate,
  cycleOf,
  daysBetween,
  dueDate,
  isAllowedNewDate,
  resolveRelativeDay,
  today,
  yesterday,
} from './dateRule';

describe('dateRule', () => {
  const now = new Date(2026, 10, 22, 23, 30); // 22 Nov 2026, 11:30 pm local

  it('uses the local date, not UTC', () => {
    expect(today(now)).toBe('2026-11-22');
    expect(yesterday(now)).toBe('2026-11-21');
  });

  it('crosses month and year boundaries', () => {
    expect(yesterday(new Date(2026, 2, 1))).toBe('2026-02-28');
    expect(yesterday(new Date(2027, 0, 1))).toBe('2026-12-31');
  });

  it('resolves relative days', () => {
    expect(resolveRelativeDay('today', now)).toBe('2026-11-22');
    expect(resolveRelativeDay('yesterday', now)).toBe('2026-11-21');
  });

  it('allows only today or yesterday for new movements', () => {
    expect(isAllowedNewDate('2026-11-22', now)).toBe(true);
    expect(isAllowedNewDate('2026-11-21', now)).toBe(true);
    expect(isAllowedNewDate('2026-11-20', now)).toBe(false);
    expect(isAllowedNewDate('2026-11-23', now)).toBe(false);
  });

  it('counts days between dates', () => {
    expect(daysBetween('2026-11-15', '2026-11-22')).toBe(7);
    expect(daysBetween('2026-10-31', '2026-11-01')).toBe(1);
  });
});

describe('credit card dates', () => {
  it('closes on the second-to-last day of the month', () => {
    expect(cutoffDate('2026-11')).toBe('2026-11-29');
    expect(cutoffDate('2026-12')).toBe('2026-12-30');
    expect(cutoffDate('2027-02')).toBe('2027-02-27');
    expect(cutoffDate('2028-02')).toBe('2028-02-28');
  });

  it('is due 10 days after the cutoff, across years', () => {
    expect(dueDate('2026-11-29')).toBe('2026-12-09');
    expect(dueDate('2026-12-30')).toBe('2027-01-09');
    expect(dueDate('2027-02-27')).toBe('2027-03-09');
  });

  it('bills a purchase up to the cutoff in that month, after it in the next', () => {
    expect(cycleOf('2026-11-01')).toBe('2026-11-29');
    expect(cycleOf('2026-11-29')).toBe('2026-11-29');
    expect(cycleOf('2026-11-30')).toBe('2026-12-30');
    expect(cycleOf('2026-12-31')).toBe('2027-01-30');
  });

  it('adds days across months', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
  });
});
