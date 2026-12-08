import { Injectable } from '@nestjs/common';

import { BalanceService } from '../balance/balance.service';
import { BudgetService } from '../budget/budget.service';
import { DEFAULT_TIME_ZONE } from '../common/time-zone';
import { ExpensesService } from '../expenses/expenses.service';
import { SavingsService } from '../savings/savings.service';
import { User } from '../users/entities/user.entity';

export interface FinancialContext {
  /** Plain-text summary of the user's real numbers, for Claude's system prompt. */
  text: string;
  /** False when the user has not logged any income, expense, saving or budget yet. */
  hasData: boolean;
}

/** Builds the money summary Claude is allowed to talk about (chat and daily tips share it). */
@Injectable()
export class FinancialContextService {
  constructor(
    private readonly expensesService: ExpensesService,
    private readonly savingsService: SavingsService,
    private readonly budgetService: BudgetService,
    private readonly balanceService: BalanceService,
  ) {}

  async buildForUser(user: User, timeZone = DEFAULT_TIME_ZONE): Promise<FinancialContext> {
    const [expenseSummary, savingsSummary, budgetEvaluation, balance] = await Promise.all([
      this.expensesService.getSummaryForUser(user, new Date(), timeZone).catch(() => null),
      this.savingsService.getSummaryForUser(user).catch(() => null),
      this.budgetService.getEvaluationForUser(user, new Date(), timeZone).catch(() => null),
      this.balanceService.getOverviewForUser(user, new Date(), timeZone).catch(() => null),
    ]);

    const topCategories = expenseSummary?.spendingByCategory
      .slice(0, 3)
      .map((row) => `${row.category}: ${row.total}`)
      .join(', ');

    const balanceLines =
      balance?.balances
        .filter((row) => row.income || row.expenses || row.savings)
        .map(
          (row) =>
            `${row.currency}: available ${row.available} (all-time income ${row.income}, expenses ${row.expenses}, ` +
            `in savings ${row.savings}; this month income ${row.incomeThisMonth}, spent ${row.expensesThisMonth}).`,
        ) ?? [];

    const hasBudget = !!budgetEvaluation && budgetEvaluation.totalBudget > 0;
    const hasData =
      balanceLines.length > 0 ||
      (expenseSummary?.transactionCountThisMonth ?? 0) > 0 ||
      (savingsSummary?.totalSaved ?? 0) > 0 ||
      (savingsSummary?.activeGoals ?? 0) + (savingsSummary?.completedGoals ?? 0) > 0 ||
      hasBudget;

    const text = [
      balance ? `Preferred currency: ${balance.preferredCurrency}.` : '',
      balanceLines.length ? `Money by currency:\n${balanceLines.join('\n')}` : 'No income, expenses or savings logged yet.',
      expenseSummary
        ? `Spent this month: ${expenseSummary.totalSpentThisMonth} across ${expenseSummary.transactionCountThisMonth} expenses ` +
          `(top categories: ${topCategories || 'none yet'}). Last month: ${expenseSummary.previousMonthTotal}.`
        : 'Spending data is currently unavailable.',
      savingsSummary
        ? `Total saved: ${savingsSummary.totalSaved}. Active goals: ${savingsSummary.activeGoals}, completed: ${savingsSummary.completedGoals}.` +
          (savingsSummary.plan?.isEnabled ? ` Daily savings streak: ${savingsSummary.plan.currentStreak} days.` : '')
        : 'Savings data is currently unavailable.',
      hasBudget
        ? `Monthly budget: ${budgetEvaluation.totalBudget}, spent so far: ${budgetEvaluation.totalSpent}, status: ${budgetEvaluation.status}.`
        : 'No budget has been set for this month.',
    ]
      .filter(Boolean)
      .join('\n');

    return { text, hasData };
  }
}
