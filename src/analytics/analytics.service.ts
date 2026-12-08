import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { toMoneyNumber } from '../common/input-validators';
import { DEFAULT_TIME_ZONE, getLocalClock, resolveTimeZone } from '../common/time-zone';
import { Expense } from '../expenses/entities/expense.entity';
import { DailySavings } from '../savings/entities/daily-savings.entity';
import { SavingsGoal } from '../savings/entities/savings-goal.entity';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { User } from '../users/entities/user.entity';
import { AnalyticsPeriod, getPeriodWindow, truncUnit } from './analytics-periods';

export interface ExpenseAnalytics {
  /** Everything here is in this one currency (the user's preferred one). */
  currency: string;
  period: AnalyticsPeriod;
  range: { from: string; to: string };
  total: number;
  transactionCount: number;
  previousTotal: number;
  /** total − previousTotal */
  change: number;
  /** null when there was nothing in the previous period to compare with. */
  changePercent: number | null;
  categories: { category: string; total: number; percent: number }[];
  topCategory: { category: string; total: number; percent: number } | null;
  /** Oldest first; the last entry is the current period. Empty periods are included as 0. */
  trend: { key: string; total: number }[];
  /** Other currencies the user has expenses in; not included in any figure above. */
  otherCurrencies: string[];
}

export interface SavingsAnalytics {
  currency: string;
  totalSaved: number;
  /** Last 6 calendar months, oldest first. `saved` is added that month; `cumulative` is the running total. */
  series: { key: string; saved: number; cumulative: number }[];
  goals: { total: number; completed: number; active: number; completionRate: number };
  otherCurrencies: string[];
}

const SAVINGS_MONTHS = 6;

/** Time zone names only ever hold these characters; anything else never reaches the query. */
function safeZoneLiteral(timeZone: string): string {
  const zone = resolveTimeZone(timeZone);
  return /^[A-Za-z0-9_+\-/]+$/.test(zone) ? zone : DEFAULT_TIME_ZONE;
}

function percentOf(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

@Injectable()
export class AnalyticsService {
  constructor(
    @InjectRepository(Expense) private readonly expensesRepository: Repository<Expense>,
    @InjectRepository(SavingsGoal) private readonly goalsRepository: Repository<SavingsGoal>,
    @InjectRepository(DailySavings) private readonly savingsEntriesRepository: Repository<DailySavings>,
    private readonly userPreferencesService: UserPreferencesService,
  ) {}

  async getExpenseAnalytics(
    user: User,
    period: AnalyticsPeriod,
    now = new Date(),
    timeZone = DEFAULT_TIME_ZONE,
  ): Promise<ExpenseAnalytics> {
    const zone = safeZoneLiteral(timeZone);
    const window = getPeriodWindow(period, now, zone);
    const preferences = await this.userPreferencesService.getForUser(user);
    const currency = preferences.preferredCurrency;
    const windowStart = window.buckets[0].start;
    const windowEnd = window.current.end;

    const [currentRow, previousRow, categoryRows, trendRows, currencyRows] = await Promise.all([
      this.expensesRepository
        .createQueryBuilder('expense')
        .select('COALESCE(SUM(expense.amount), 0)', 'total')
        .addSelect('COUNT(expense.id)', 'count')
        .where('expense.userId = :userId', { userId: user.id })
        .andWhere('expense.currency = :currency', { currency })
        .andWhere('expense.date >= :from AND expense.date < :to', {
          from: window.current.start,
          to: window.current.end,
        })
        .getRawOne<{ total: string; count: string }>(),
      this.expensesRepository
        .createQueryBuilder('expense')
        .select('COALESCE(SUM(expense.amount), 0)', 'total')
        .where('expense.userId = :userId', { userId: user.id })
        .andWhere('expense.currency = :currency', { currency })
        .andWhere('expense.date >= :from AND expense.date < :to', {
          from: window.previous.start,
          to: window.previous.end,
        })
        .getRawOne<{ total: string }>(),
      this.expensesRepository
        .createQueryBuilder('expense')
        .select('expense.category', 'category')
        .addSelect('COALESCE(SUM(expense.amount), 0)', 'total')
        .where('expense.userId = :userId', { userId: user.id })
        .andWhere('expense.currency = :currency', { currency })
        .andWhere('expense.date >= :from AND expense.date < :to', {
          from: window.current.start,
          to: window.current.end,
        })
        .groupBy('expense.category')
        .orderBy('total', 'DESC')
        .getRawMany<{ category: string; total: string }>(),
      this.expensesRepository
        .createQueryBuilder('expense')
        // The zone is inlined (checked above) and the unit comes from a fixed list: the same expression
        // is needed in SELECT and GROUP BY, and separate query parameters would not match each other.
        .select(`to_char(date_trunc('${truncUnit(period)}', expense.date AT TIME ZONE '${zone}'), 'YYYY-MM-DD')`, 'bucket')
        .addSelect('COALESCE(SUM(expense.amount), 0)', 'total')
        .where('expense.userId = :userId', { userId: user.id })
        .andWhere('expense.currency = :currency', { currency })
        .andWhere('expense.date >= :from AND expense.date < :to', { from: windowStart, to: windowEnd })
        .groupBy('bucket')
        .getRawMany<{ bucket: string; total: string }>(),
      this.expensesRepository
        .createQueryBuilder('expense')
        .select('DISTINCT expense.currency', 'currency')
        .where('expense.userId = :userId', { userId: user.id })
        .andWhere('expense.date >= :from AND expense.date < :to', { from: windowStart, to: windowEnd })
        .andWhere('expense.currency <> :currency', { currency })
        .getRawMany<{ currency: string }>(),
    ]);

    const total = toMoneyNumber(currentRow?.total);
    const previousTotal = toMoneyNumber(previousRow?.total);
    const categories = categoryRows.map((row) => {
      const amount = toMoneyNumber(row.total);
      return { category: row.category, total: amount, percent: percentOf(amount, total) };
    });
    const trendByKey = new Map(trendRows.map((row) => [row.bucket, toMoneyNumber(row.total)]));

    return {
      currency,
      period,
      range: { from: window.current.start.toISOString(), to: window.current.end.toISOString() },
      total,
      transactionCount: Number(currentRow?.count ?? 0),
      previousTotal,
      change: toMoneyNumber(total - previousTotal),
      changePercent: previousTotal > 0 ? Math.round(((total - previousTotal) / previousTotal) * 100) : null,
      categories,
      topCategory: categories[0] ?? null,
      trend: window.buckets.map((bucket) => ({ key: bucket.key, total: trendByKey.get(bucket.key) ?? 0 })),
      otherCurrencies: currencyRows.map((row) => row.currency).sort(),
    };
  }

  async getSavingsAnalytics(user: User, now = new Date(), timeZone = DEFAULT_TIME_ZONE): Promise<SavingsAnalytics> {
    const clock = getLocalClock(now, timeZone);
    const preferences = await this.userPreferencesService.getForUser(user);
    const currency = preferences.preferredCurrency;

    const monthKeys: string[] = [];
    for (let back = SAVINGS_MONTHS - 1; back >= 0; back -= 1) {
      const month = new Date(Date.UTC(clock.year, clock.month - 1 - back, 1));
      monthKeys.push(`${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, '0')}-01`);
    }
    const windowStart = monthKeys[0];

    const [goals, looseRow, beforeRow, monthRows, currencyRows] = await Promise.all([
      this.goalsRepository
        .createQueryBuilder('goal')
        .where('goal.userId = :userId', { userId: user.id })
        .andWhere('goal.currency = :currency', { currency })
        .getMany(),
      // Savings added without a goal are counted on their own; money inside goals is each goal's currentAmount.
      this.savingsEntriesRepository
        .createQueryBuilder('entry')
        .select('COALESCE(SUM(entry.amount), 0)', 'total')
        .where('entry.userId = :userId', { userId: user.id })
        .andWhere('entry.currency = :currency', { currency })
        .andWhere('entry.goalId IS NULL')
        .getRawOne<{ total: string }>(),
      this.savingsEntriesRepository
        .createQueryBuilder('entry')
        .select('COALESCE(SUM(entry.amount), 0)', 'total')
        .where('entry.userId = :userId', { userId: user.id })
        .andWhere('entry.currency = :currency', { currency })
        .andWhere('entry.date < :windowStart', { windowStart })
        .getRawOne<{ total: string }>(),
      this.savingsEntriesRepository
        .createQueryBuilder('entry')
        .select(`to_char(date_trunc('month', entry.date), 'YYYY-MM-DD')`, 'bucket')
        .addSelect('COALESCE(SUM(entry.amount), 0)', 'total')
        .where('entry.userId = :userId', { userId: user.id })
        .andWhere('entry.currency = :currency', { currency })
        .andWhere('entry.date >= :windowStart', { windowStart })
        .groupBy('bucket')
        .getRawMany<{ bucket: string; total: string }>(),
      this.savingsEntriesRepository
        .createQueryBuilder('entry')
        .select('DISTINCT entry.currency', 'currency')
        .where('entry.userId = :userId', { userId: user.id })
        .andWhere('entry.currency <> :currency', { currency })
        .getRawMany<{ currency: string }>(),
    ]);

    const savedByMonth = new Map(monthRows.map((row) => [row.bucket, toMoneyNumber(row.total)]));
    let running = toMoneyNumber(beforeRow?.total);
    const series = monthKeys.map((key) => {
      const saved = savedByMonth.get(key) ?? 0;
      running = toMoneyNumber(running + saved);
      return { key, saved, cumulative: running };
    });

    const completed = goals.filter((goal) => goal.isCompleted).length;
    const inGoals = goals.reduce((sum, goal) => sum + toMoneyNumber(goal.currentAmount), 0);

    return {
      currency,
      totalSaved: toMoneyNumber(inGoals + toMoneyNumber(looseRow?.total)),
      series,
      goals: {
        total: goals.length,
        completed,
        active: goals.length - completed,
        completionRate: percentOf(completed, goals.length),
      },
      otherCurrencies: currencyRows.map((row) => row.currency).sort(),
    };
  }
}
