export const RELATIVE_DAYS = ['today', 'yesterday'] as const;

export type RelativeDay = (typeof RELATIVE_DAYS)[number];

/** 'YYYY-MM-DD' in the phone's local time zone (not UTC, which would shift evening movements). */
export function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function today(now: Date = new Date()): string {
  return toIsoDate(now);
}

export function yesterday(now: Date = new Date()): string {
  return toIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
}

export function resolveRelativeDay(day: RelativeDay, now: Date = new Date()): string {
  return day === 'today' ? today(now) : yesterday(now);
}

/** A new movement can only be dated today or yesterday. Edits keep their original date. */
export function isAllowedNewDate(date: string, now: Date = new Date()): boolean {
  return date === today(now) || date === yesterday(now);
}

/** Whole days from `from` to `to`, both 'YYYY-MM-DD'. */
export function daysBetween(from: string, to: string): number {
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((parseIsoDate(to).getTime() - parseIsoDate(from).getTime()) / msPerDay);
}

function parseIsoDate(date: string): Date {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** `date` ('YYYY-MM-DD') moved `days` days, across months and years. */
export function addDays(date: string, days: number): string {
  const d = parseIsoDate(date);
  return toIsoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

/** Credit card statement close: the second-to-last day of `month` ('YYYY-MM'). */
export function cutoffDate(month: string): string {
  const [year = 0, m = 1] = month.split('-').map(Number);
  // Day 0 of the next month is this month's last day.
  return toIsoDate(new Date(year, m, -1));
}

/** Last day to pay a statement: 10 days after its cutoff. */
export function dueDate(cutoff: string): string {
  return addDays(cutoff, 10);
}

/** Cutoff of the statement a purchase on `date` is billed in: its month's, or the next one's after it. */
export function cycleOf(date: string): string {
  const cutoff = cutoffDate(date.slice(0, 7));
  return date <= cutoff ? cutoff : cutoffDate(addDays(cutoff, 5).slice(0, 7));
}
