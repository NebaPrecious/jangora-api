import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { getPeriodWindow } from '../analytics/analytics-periods';
import { DEFAULT_TIME_ZONE, getLocalClock, startOfLocalDay } from '../common/time-zone';
import { ExpensesService } from '../expenses/expenses.service';
import { User } from '../users/entities/user.entity';
import { BudgetStatus, CategoryEvaluation, evaluateBudget, toMoneyNumber } from './budget-evaluation';
import { budgetPeriodFields } from './budget-period';
import { BudgetEvaluation, BudgetService } from './budget.service';
import { Budget } from './entities/budget.entity';

export interface BudgetReport {
  period: 'month' | 'week';
  currency: string;
  /** First local day of the report, YYYY-MM-DD. */
  from: string;
  /** Last local day of the report, YYYY-MM-DD. */
  to: string;
  /** False when no budget amounts were set for the period, so there is nothing to compare with. */
  hasBudget: boolean;
  totalBudget: number;
  totalSpent: number;
  totalRemaining: number;
  percentUsed: number;
  status: BudgetStatus;
  categories: CategoryEvaluation[];
  suggestions: string[];
  /** Periods that can be opened, newest first. Months are YYYY-MM; weeks are the Monday, YYYY-MM-DD. */
  availablePeriods: string[];
}

const MONTHS_LISTED = 12;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function dateKey(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function parseDateKey(key: string): { year: number; month: number; day: number } {
  const [year, month, day] = key.split('-').map(Number);
  return { year, month, day };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

@Injectable()
export class BudgetReportsService {
  constructor(
    @InjectRepository(Budget) private readonly budgetRepository: Repository<Budget>,
    private readonly budgetService: BudgetService,
    private readonly expensesService: ExpensesService,
  ) {}

  /** How a past (or the current) month went against the budget that was set for it. */
  async getMonthlyReport(
    user: User,
    month: string | undefined,
    now = new Date(),
    timeZone = DEFAULT_TIME_ZONE,
    currencyInput?: string,
  ): Promise<BudgetReport> {
    const [currency, language] = await Promise.all([
      this.budgetService.resolveCurrency(user, currencyInput),
      this.budgetService.languageFor(user),
    ]);
    const clock = getLocalClock(now, timeZone);
    const { year, month: monthNumber } = month ? this.parseMonth(month) : { year: clock.year, month: clock.month };

    const [budget, rows, spending] = await Promise.all([
      this.budgetRepository.findOne({ where: { userId: user.id, currency, year, month: monthNumber } }),
      this.budgetRepository.find({ where: { userId: user.id, currency }, order: { year: 'DESC', month: 'DESC' } }),
      this.expensesService.getSpendingForPeriod(
        user,
        startOfLocalDay(year, monthNumber, 1, timeZone),
        startOfLocalDay(year, monthNumber + 1, 1, timeZone),
        currency,
      ),
    ]);

    const figures = evaluateBudget({
      currency,
      totalBudget: toMoneyNumber(budget?.totalBudget),
      categoryBudgets: budget?.categoryBudgets ?? {},
      totalSpent: spending.total,
      spentByCategory: spending.byCategory,
      language,
    });

    return {
      period: 'month',
      from: dateKey(year, monthNumber, 1),
      to: dateKey(year, monthNumber, daysInMonth(year, monthNumber)),
      hasBudget: this.hasBudgetAmounts(figures.totalBudget, figures.categories.length),
      availablePeriods: this.monthKeys(rows, clock.year, clock.month),
      ...figures,
    };
  }

  /**
   * How a week (Monday to Sunday) went. Budgets are monthly, so the week's budget is each day's share:
   * the month's budget divided by its days, added up over the week. A week that spans two months uses both.
   */
  async getWeeklyReport(
    user: User,
    week: string | undefined,
    now = new Date(),
    timeZone = DEFAULT_TIME_ZONE,
    currencyInput?: string,
  ): Promise<BudgetReport> {
    const [currency, language] = await Promise.all([
      this.budgetService.resolveCurrency(user, currencyInput),
      this.budgetService.languageFor(user),
    ]);
    const available = getPeriodWindow('week', now, timeZone).buckets.map((bucket) => bucket.key).reverse();
    const monday = week ? this.mondayOf(week) : available[0];
    const start = parseDateKey(monday);

    const days = Array.from({ length: 7 }, (_, index) => {
      const key = dateKey(start.year, start.month, start.day + index);
      return parseDateKey(key);
    });
    const monthsTouched = [...new Map(days.map((day) => [`${day.year}-${day.month}`, day])).values()];

    const [budgets, spending] = await Promise.all([
      Promise.all(
        monthsTouched.map((day) =>
          this.budgetRepository.findOne({ where: { userId: user.id, currency, year: day.year, month: day.month } }),
        ),
      ),
      this.expensesService.getSpendingForPeriod(
        user,
        startOfLocalDay(start.year, start.month, start.day, timeZone),
        startOfLocalDay(start.year, start.month, start.day + 7, timeZone),
        currency,
      ),
    ]);

    let totalBudget = 0;
    const categoryBudgets: Record<string, number> = {};

    monthsTouched.forEach((monthDay, index) => {
      const budget = budgets[index];
      if (!budget) return;

      const daysThisMonth = days.filter((day) => day.year === monthDay.year && day.month === monthDay.month).length;
      const share = daysThisMonth / daysInMonth(monthDay.year, monthDay.month);

      totalBudget += toMoneyNumber(budget.totalBudget) * share;
      // Every category with a budget, built-in or custom.
      for (const [category, value] of Object.entries(budget.categoryBudgets ?? {})) {
        const amount = toMoneyNumber(value);
        if (amount > 0) {
          categoryBudgets[category] = (categoryBudgets[category] ?? 0) + amount * share;
        }
      }
    });

    const figures = evaluateBudget({
      currency,
      totalBudget: toMoneyNumber(totalBudget),
      categoryBudgets,
      totalSpent: spending.total,
      spentByCategory: spending.byCategory,
      wording: 'weekly',
      language,
    });
    const last = days[6];

    return {
      period: 'week',
      from: monday,
      to: dateKey(last.year, last.month, last.day),
      hasBudget: this.hasBudgetAmounts(figures.totalBudget, figures.categories.length),
      availablePeriods: available,
      ...figures,
    };
  }

  /**
   * GET /budget/evaluation?period=week: the current week (Monday to Sunday) measured the same way as the
   * weekly report, so both screens show the same numbers.
   */
  async getWeekEvaluation(
    user: User,
    now = new Date(),
    timeZone = DEFAULT_TIME_ZONE,
    currencyInput?: string,
  ): Promise<BudgetEvaluation> {
    // Makes sure this month's budget exists (a new month starts from the last one) before the week reads it.
    const budget = await this.budgetService.getCurrentBudgetForUser(user, now, timeZone, currencyInput);
    const report = await this.getWeeklyReport(user, undefined, now, timeZone, budget.currency);

    return {
      month: budget.month,
      year: budget.year,
      carryOverEnabled: budget.carryOverEnabled,
      currency: report.currency,
      totalBudget: report.totalBudget,
      totalSpent: report.totalSpent,
      totalRemaining: report.totalRemaining,
      percentUsed: report.percentUsed,
      status: report.status,
      categories: report.categories,
      suggestions: report.suggestions,
      ...budgetPeriodFields('week', report.from, report.to, getLocalClock(now, timeZone).date, report.totalRemaining),
    };
  }

  private hasBudgetAmounts(totalBudget: number, categoryCount: number): boolean {
    return totalBudget > 0 || categoryCount > 0;
  }

  /** Months with a budget set, newest first, always including the current month. */
  private monthKeys(rows: Budget[], currentYear: number, currentMonth: number): string[] {
    const keys = new Set<string>([`${currentYear}-${pad(currentMonth)}`]);

    for (const row of rows) {
      if (
        toMoneyNumber(row.totalBudget) > 0 ||
        Object.values(row.categoryBudgets ?? {}).some((amount) => toMoneyNumber(amount) > 0)
      ) {
        keys.add(`${row.year}-${pad(row.month)}`);
      }
    }

    return [...keys].sort().reverse().slice(0, MONTHS_LISTED);
  }

  private parseMonth(value: string): { year: number; month: number } {
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);

    if (!match) {
      throw new BadRequestException('month must look like 2026-11.');
    }

    return { year: Number(match[1]), month: Number(match[2]) };
  }

  /** Any day in a week (YYYY-MM-DD) to that week's Monday. */
  private mondayOf(value: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

    if (!match) {
      throw new BadRequestException('week must be a date like 2026-11-30.');
    }

    const { year, month, day } = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    return dateKey(year, month, day - ((weekday + 6) % 7));
  }
}
