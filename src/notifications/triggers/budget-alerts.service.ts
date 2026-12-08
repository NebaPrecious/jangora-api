import { Injectable } from '@nestjs/common';

import { BudgetService } from '../../budget/budget.service';
import { User } from '../../users/entities/user.entity';
import { NotificationType } from '../notification-types';
import { NotificationsService } from '../notifications.service';
import { formatMoney } from './format';

/** Percent of a budget used at which the user is told, highest first (the doc: 70%, 90%, exceeded). */
export const BUDGET_THRESHOLDS = [100, 90, 70] as const;

interface BudgetScope {
  /** Part of the dedupe key: "total" or "category-Food". */
  key: string;
  /** Wording for the message: "monthly budget" or "Food budget". */
  label: string;
  budget: number;
  spent: number;
  percentUsed: number;
}

@Injectable()
export class BudgetAlertsService {
  constructor(
    private readonly budgetService: BudgetService,
    private readonly notificationsService: NotificationsService,
  ) {}

  /**
   * Tells the user when this month's total budget, or any category budget, has crossed 70%, 90% or 100%.
   * Each threshold is sent once per budget per month, even if this runs after every expense.
   */
  async check(user: User, timeZone: string, now = new Date()): Promise<void> {
    const { currencies } = await this.budgetService.getBudgetCurrenciesForUser(user, now, timeZone);

    for (const currency of currencies) {
      await this.checkCurrency(user, timeZone, now, currency);
    }
  }

  private async checkCurrency(user: User, timeZone: string, now: Date, currency: string): Promise<void> {
    const evaluation = await this.budgetService.getEvaluationForUser(user, now, timeZone, currency);
    const month = `${evaluation.year}-${String(evaluation.month).padStart(2, '0')}`;

    const scopes: BudgetScope[] = [];

    if (evaluation.totalBudget > 0) {
      scopes.push({
        key: 'total',
        label: 'monthly budget',
        budget: evaluation.totalBudget,
        spent: evaluation.totalSpent,
        percentUsed: evaluation.percentUsed,
      });
    }

    evaluation.categories.forEach((category) =>
      scopes.push({
        key: `category-${category.category}`,
        label: `${category.category} budget`,
        budget: category.budget,
        spent: category.spent,
        percentUsed: category.percentUsed,
      }),
    );

    for (const scope of scopes) {
      const threshold = BUDGET_THRESHOLDS.find((value) => scope.percentUsed >= value);

      if (!threshold) {
        continue;
      }

      const money = (amount: number) => formatMoney(amount, evaluation.currency);
      const spentOfBudget = `You've spent ${money(scope.spent)} of your ${money(scope.budget)} ${scope.label}`;
      const isExceeded = threshold === 100;
      const isTotal = scope.key === 'total';
      const subject = isTotal ? 'budget' : scope.label;

      await this.notificationsService.notify(user, {
        type: isExceeded ? NotificationType.BUDGET_EXCEEDED : NotificationType.BUDGET_WARNING,
        title: isExceeded
          ? `You're over your ${subject}`
          : threshold === 90
            ? `You're close to your ${subject}`
            : `${threshold}% of your ${subject} used`,
        body: isExceeded
          ? `${spentOfBudget}, which is ${money(scope.spent - scope.budget)} over.`
          : `${spentOfBudget}. ${money(scope.budget - scope.spent)} left this month.`,
        route: '/budget',
        dedupeKey: `budget:${month}:${evaluation.currency}:${scope.key}:${threshold}`,
      });
    }
  }
}
