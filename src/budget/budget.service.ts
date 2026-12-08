import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ExpenseCategory } from '../expenses/entities/expense.entity';
import { DEFAULT_TIME_ZONE, getMonthRange } from '../common/time-zone';
import { ExpensesService } from '../expenses/expenses.service';
import { User } from '../users/entities/user.entity';
import { Budget, CategoryBudgets } from './entities/budget.entity';

export interface BudgetSettingsInput {
  totalBudget?: string;
  currency?: string;
  categoryBudgets?: CategoryBudgets;
}

export type BudgetStatus = 'on-track' | 'warning' | 'over';

export interface CategoryEvaluation {
  category: ExpenseCategory;
  budget: number;
  spent: number;
  remaining: number;
  percentUsed: number;
  status: BudgetStatus;
}

export interface BudgetEvaluation {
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
}

const WARNING_THRESHOLD = 70;
const OVER_THRESHOLD = 100;

@Injectable()
export class BudgetService {
  constructor(
    @InjectRepository(Budget)
    private readonly budgetRepository: Repository<Budget>,
    private readonly expensesService: ExpensesService,
  ) {}

  async getCurrentBudgetForUser(user: User, now = new Date(), timeZone = DEFAULT_TIME_ZONE): Promise<Budget> {
    return this.getOrCreateCurrentBudget(user, now, timeZone);
  }

  async upsertCurrentBudgetForUser(
    user: User,
    input: BudgetSettingsInput,
    now = new Date(),
    timeZone = DEFAULT_TIME_ZONE,
  ): Promise<Budget> {
    const budget = await this.getOrCreateCurrentBudget(user, now, timeZone);

    if (input.totalBudget !== undefined) budget.totalBudget = input.totalBudget;
    if (input.currency !== undefined) budget.currency = input.currency;
    if (input.categoryBudgets !== undefined) {
      budget.categoryBudgets = { ...budget.categoryBudgets, ...input.categoryBudgets };
    }

    return this.budgetRepository.save(budget);
  }

  async getEvaluationForUser(user: User, now = new Date(), timeZone = DEFAULT_TIME_ZONE): Promise<BudgetEvaluation> {
    const [budget, summary] = await Promise.all([
      this.getOrCreateCurrentBudget(user, now, timeZone),
      this.expensesService.getSummaryForUser(user, now, timeZone),
    ]);

    const spentByCategory = new Map(summary.spendingByCategory.map((row) => [row.category, row.total]));

    const categories: CategoryEvaluation[] = Object.entries(budget.categoryBudgets)
      .filter(([, amount]) => this.toMoneyNumber(amount) > 0)
      .map(([category, amount]) => {
        const budgetAmount = this.toMoneyNumber(amount);
        const spent = spentByCategory.get(category as ExpenseCategory) ?? 0;
        const percentUsed = this.percentUsed(spent, budgetAmount);

        return {
          category: category as ExpenseCategory,
          budget: budgetAmount,
          spent,
          remaining: this.toMoneyNumber(budgetAmount - spent),
          percentUsed,
          status: this.statusFor(percentUsed),
        };
      })
      .sort((a, b) => b.percentUsed - a.percentUsed);

    const totalBudget = this.toMoneyNumber(budget.totalBudget);
    const totalSpent = summary.totalSpentThisMonth;
    const percentUsed = this.percentUsed(totalSpent, totalBudget);
    const status = this.statusFor(percentUsed);

    return {
      month: budget.month,
      year: budget.year,
      currency: budget.currency,
      totalBudget,
      totalSpent,
      totalRemaining: this.toMoneyNumber(totalBudget - totalSpent),
      percentUsed,
      status,
      categories,
      suggestions: this.buildSuggestions(status, percentUsed, categories),
    };
  }

  private async getOrCreateCurrentBudget(user: User, now: Date, timeZone: string): Promise<Budget> {
    const { month, year } = getMonthRange(now, timeZone);

    const existing = await this.budgetRepository.findOne({ where: { userId: user.id, month, year } });

    if (existing) {
      return existing;
    }

    return this.budgetRepository.save(
      this.budgetRepository.create({
        user,
        userId: user.id,
        month,
        year,
        totalBudget: '0.00',
        currency: 'XAF',
        categoryBudgets: {},
      }),
    );
  }

  private percentUsed(spent: number, budgetAmount: number): number {
    if (budgetAmount <= 0) return 0;
    return Math.round((spent / budgetAmount) * 1000) / 10;
  }

  private statusFor(percentUsed: number): BudgetStatus {
    if (percentUsed >= OVER_THRESHOLD) return 'over';
    if (percentUsed >= WARNING_THRESHOLD) return 'warning';
    return 'on-track';
  }

  private buildSuggestions(overallStatus: BudgetStatus, overallPercent: number, categories: CategoryEvaluation[]): string[] {
    const suggestions: string[] = [];

    categories
      .filter((category) => category.status !== 'on-track')
      .forEach((category) => {
        if (category.status === 'over') {
          const overBy = Math.round(category.percentUsed - 100);
          suggestions.push(`You overspent on ${category.category} by ${overBy}%. Consider reducing spending there.`);
        } else {
          suggestions.push(`You've used ${Math.round(category.percentUsed)}% of your ${category.category} budget. Keep an eye on it.`);
        }
      });

    if (overallStatus === 'over') {
      suggestions.push(`You're ${Math.round(overallPercent - 100)}% over your overall monthly budget.`);
    } else if (overallStatus === 'warning') {
      suggestions.push(`You've used ${Math.round(overallPercent)}% of your overall monthly budget.`);
    }

    return suggestions;
  }

  private toMoneyNumber(value: string | number | null | undefined): number {
    return Number(Number(value ?? 0).toFixed(2));
  }
}
