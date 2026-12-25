import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, QueryFailedError, Repository } from 'typeorm';

import { DEFAULT_TIME_ZONE, getLocalClock, getMonthRange } from '../common/time-zone';
import { ExpensesService } from '../expenses/expenses.service';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { User } from '../users/entities/user.entity';
import { BudgetStatus, CategoryEvaluation, evaluateBudget, toMoneyNumber } from './budget-evaluation';
import { BudgetPeriodFields, budgetPeriodFields, monthBounds } from './budget-period';
import { Budget, CategoryBudgets } from './entities/budget.entity';

export type { BudgetStatus, CategoryEvaluation } from './budget-evaluation';

export interface BudgetSettingsInput {
  totalBudget?: string;
  /** Which currency's budget to update (the user's preferred currency when left out). */
  currency?: string;
  categoryBudgets?: CategoryBudgets;
  carryOverEnabled?: boolean;
}

export interface BudgetEvaluation extends BudgetPeriodFields {
  month: number;
  year: number;
  currency: string;
  totalBudget: number;
  totalSpent: number;
  totalRemaining: number;
  percentUsed: number;
  status: BudgetStatus;
  categories: CategoryEvaluation[];
  suggestions: string[];
  carryOverEnabled: boolean;
}

const UNIQUE_VIOLATION = '23505';

@Injectable()
export class BudgetService {
  constructor(
    @InjectRepository(Budget)
    private readonly budgetRepository: Repository<Budget>,
    private readonly expensesService: ExpensesService,
    private readonly userPreferencesService: UserPreferencesService,
  ) {}

  /** The user's current-month budget in `currency` (their preferred currency when left out). */
  async getCurrentBudgetForUser(
    user: User,
    now = new Date(),
    timeZone = DEFAULT_TIME_ZONE,
    currency?: string,
  ): Promise<Budget> {
    return this.getOrCreateCurrentBudget(user, now, timeZone, await this.resolveCurrency(user, currency));
  }

  async upsertCurrentBudgetForUser(
    user: User,
    input: BudgetSettingsInput,
    now = new Date(),
    timeZone = DEFAULT_TIME_ZONE,
  ): Promise<Budget> {
    const budget = await this.getOrCreateCurrentBudget(user, now, timeZone, await this.resolveCurrency(user, input.currency));

    if (input.totalBudget !== undefined) budget.totalBudget = input.totalBudget;
    if (input.carryOverEnabled !== undefined) budget.carryOverEnabled = input.carryOverEnabled;
    // The app sends the whole set (categories left out have no budget), so it replaces the stored one.
    if (input.categoryBudgets !== undefined) budget.categoryBudgets = { ...input.categoryBudgets };

    return this.budgetRepository.save(budget);
  }

  async getEvaluationForUser(
    user: User,
    now = new Date(),
    timeZone = DEFAULT_TIME_ZONE,
    currency?: string,
  ): Promise<BudgetEvaluation> {
    const budget = await this.getOrCreateCurrentBudget(user, now, timeZone, await this.resolveCurrency(user, currency));
    const range = getMonthRange(now, timeZone);
    const [spending, language] = await Promise.all([
      this.expensesService.getSpendingForPeriod(user, range.start, range.next, budget.currency),
      this.userPreferencesService.getLanguageForUser(user),
    ]);

    const figures = evaluateBudget({
      currency: budget.currency,
      totalBudget: toMoneyNumber(budget.totalBudget),
      categoryBudgets: budget.categoryBudgets,
      totalSpent: spending.total,
      spentByCategory: spending.byCategory,
      language,
    });

    const bounds = monthBounds(budget.year, budget.month);

    return {
      month: budget.month,
      year: budget.year,
      carryOverEnabled: budget.carryOverEnabled,
      ...figures,
      ...budgetPeriodFields('month', bounds.start, bounds.end, getLocalClock(now, timeZone).date, figures.totalRemaining),
    };
  }

  /**
   * The currencies the user budgets in: their preferred one, plus any currency with an amount set this
   * month or last. Preferred currency first, the rest in alphabetical order.
   */
  async getBudgetCurrenciesForUser(user: User, now = new Date(), timeZone = DEFAULT_TIME_ZONE) {
    const [preferences, rows] = await Promise.all([
      this.userPreferencesService.getForUser(user),
      this.recentBudgets(user, now, timeZone),
    ]);
    const preferred = preferences.preferredCurrency;
    const others = [...new Set(rows.filter((row) => this.hasAmounts(row)).map((row) => row.currency))]
      .filter((currency) => currency !== preferred)
      .sort();

    return { preferredCurrency: preferred, currencies: [preferred, ...others] };
  }

  /** The language this user's server-written texts (budget tips, reports) use. */
  async languageFor(user: User) {
    return this.userPreferencesService.getLanguageForUser(user);
  }

  async resolveCurrency(user: User, currency?: string): Promise<string> {
    if (currency) {
      return currency;
    }

    return (await this.userPreferencesService.getForUser(user)).preferredCurrency;
  }

  private async recentBudgets(user: User, now: Date, timeZone: string): Promise<Budget[]> {
    const { month, year } = getMonthRange(now, timeZone);
    const previousMonth = month === 1 ? 12 : month - 1;
    const previousYear = month === 1 ? year - 1 : year;

    return this.budgetRepository.find({
      where: [
        { userId: user.id, year, month },
        { userId: user.id, year: previousYear, month: previousMonth },
      ],
    });
  }

  private hasAmounts(budget: Budget): boolean {
    return (
      toMoneyNumber(budget.totalBudget) > 0 ||
      Object.values(budget.categoryBudgets ?? {}).some((amount) => toMoneyNumber(amount) > 0)
    );
  }

  /**
   * The budget for this month in `currency`. A new month starts from the amounts of the latest earlier
   * budget in the same currency (editable), or from zero when there is none.
   */
  private async getOrCreateCurrentBudget(user: User, now: Date, timeZone: string, currency: string): Promise<Budget> {
    const { month, year } = getMonthRange(now, timeZone);
    const where = { userId: user.id, month, year, currency };

    const existing = await this.budgetRepository.findOne({ where });

    if (existing) {
      return existing;
    }

    const earlier = await this.budgetRepository.findOne({
      where: [
        { userId: user.id, currency, year: LessThan(year) },
        { userId: user.id, currency, year, month: LessThan(month) },
      ],
      order: { year: 'DESC', month: 'DESC' },
    });

    try {
      return await this.budgetRepository.save(
        this.budgetRepository.create({
          user,
          userId: user.id,
          month,
          year,
          totalBudget: earlier?.totalBudget ?? '0.00',
          currency,
          categoryBudgets: { ...(earlier?.categoryBudgets ?? {}) },
          carryOverEnabled: earlier?.carryOverEnabled ?? false,
        }),
      );
    } catch (error) {
      // Two requests asked for this month's budget at once and the other one created it first.
      if (error instanceof QueryFailedError && (error as QueryFailedError & { code?: string }).code === UNIQUE_VIOLATION) {
        const created = await this.budgetRepository.findOne({ where });
        if (created) return created;
      }

      throw error;
    }
  }
}
