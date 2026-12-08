import { Injectable } from '@nestjs/common';

import { BudgetService } from '../../budget/budget.service';
import { UserPreferencesService } from '../../user-preferences/user-preferences.service';
import { User } from '../../users/entities/user.entity';
import { NotificationType } from '../notification-types';
import { NotificationsService } from '../notifications.service';
import { budgetAlertText } from './notification-messages';

/** Percent of a budget used at which the user is told, highest first (the doc: 70%, 90%, exceeded). */
export const BUDGET_THRESHOLDS = [100, 90, 70] as const;

interface BudgetScope {
  /** Part of the dedupe key: "total" or "category-Food". */
  key: string;
  /** null for the overall monthly budget, otherwise the expense category. */
  category: string | null;
  budget: number;
  spent: number;
  percentUsed: number;
}

@Injectable()
export class BudgetAlertsService {
  constructor(
    private readonly budgetService: BudgetService,
    private readonly notificationsService: NotificationsService,
    private readonly userPreferencesService: UserPreferencesService,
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
    const language = await this.userPreferencesService.getLanguageForUser(user);
    const month = `${evaluation.year}-${String(evaluation.month).padStart(2, '0')}`;

    const scopes: BudgetScope[] = [];

    if (evaluation.totalBudget > 0) {
      scopes.push({
        key: 'total',
        category: null,
        budget: evaluation.totalBudget,
        spent: evaluation.totalSpent,
        percentUsed: evaluation.percentUsed,
      });
    }

    evaluation.categories.forEach((category) =>
      scopes.push({
        key: `category-${category.category}`,
        category: category.category,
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

      await this.notificationsService.notify(user, {
        type: threshold === 100 ? NotificationType.BUDGET_EXCEEDED : NotificationType.BUDGET_WARNING,
        ...budgetAlertText(language, {
          threshold,
          category: scope.category,
          spent: scope.spent,
          budget: scope.budget,
          currency: evaluation.currency,
        }),
        route: '/budget',
        dedupeKey: `budget:${month}:${evaluation.currency}:${scope.key}:${threshold}`,
      });
    }
  }
}
