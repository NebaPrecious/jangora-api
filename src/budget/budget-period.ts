/** Which stretch of time a budget evaluation covers. */
export type BudgetPeriod = 'month' | 'week';

export const BUDGET_PERIODS: readonly BudgetPeriod[] = ['month', 'week'];

/** The period details the app shows next to an evaluation ("5 days left · 2,000 XAF/day"). */
export interface BudgetPeriodFields {
  period: BudgetPeriod;
  /** First local day of the period, YYYY-MM-DD. */
  periodStart: string;
  /** Last local day of the period, YYYY-MM-DD. */
  periodEnd: string;
  /** Days left in the period, today included. */
  daysLeft: number;
  /** What can still be spent per day, today included, to stay within budget (0 once over). */
  dailyAllowance: number;
  /** Same as totalRemaining (negative when over budget). */
  remaining: number;
}

function dayNumber(dateKey: string): number {
  const [year, month, day] = dateKey.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

/** Builds the period details for a period running from `periodStart` to `periodEnd`, seen on local day `today`. */
export function budgetPeriodFields(
  period: BudgetPeriod,
  periodStart: string,
  periodEnd: string,
  today: string,
  remaining: number,
): BudgetPeriodFields {
  const daysLeft = Math.max(1, dayNumber(periodEnd) - dayNumber(today) + 1);
  const dailyAllowance = Math.round((Math.max(remaining, 0) / daysLeft) * 100) / 100;

  return { period, periodStart, periodEnd, daysLeft, dailyAllowance, remaining };
}

/** First and last local day of the month, YYYY-MM-DD. */
export function monthBounds(year: number, month: number): { start: string; end: string } {
  const pad = (value: number) => String(value).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { start: `${year}-${pad(month)}-01`, end: `${year}-${pad(month)}-${pad(lastDay)}` };
}
