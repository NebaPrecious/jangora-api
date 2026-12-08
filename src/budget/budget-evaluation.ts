import { categoryLabel, Language } from '../common/language';
import { ExpenseCategory } from '../expenses/entities/expense.entity';
import { CategoryBudgets } from './entities/budget.entity';

export type BudgetStatus = 'on-track' | 'warning' | 'over';

export interface CategoryEvaluation {
  category: ExpenseCategory;
  budget: number;
  spent: number;
  remaining: number;
  percentUsed: number;
  status: BudgetStatus;
}

export interface EvaluationFigures {
  currency: string;
  totalBudget: number;
  totalSpent: number;
  totalRemaining: number;
  percentUsed: number;
  status: BudgetStatus;
  categories: CategoryEvaluation[];
  suggestions: string[];
}

export const WARNING_THRESHOLD = 70;
export const OVER_THRESHOLD = 100;

export function toMoneyNumber(value: string | number | null | undefined): number {
  return Number(Number(value ?? 0).toFixed(2));
}

export function percentUsed(spent: number, budgetAmount: number): number {
  if (budgetAmount <= 0) return 0;
  return Math.round((spent / budgetAmount) * 1000) / 10;
}

export function statusFor(percent: number): BudgetStatus {
  if (percent >= OVER_THRESHOLD) return 'over';
  if (percent >= WARNING_THRESHOLD) return 'warning';
  return 'on-track';
}

/** "monthly" reads "your overall monthly budget"; "weekly" reads "your weekly budget". */
export type EvaluationWording = 'monthly' | 'weekly';

/**
 * Compares what was spent with a budget: overall, and per category that has a budget.
 * Works for a month or a pro-rated week; only the wording of the suggestions differs.
 */
export function evaluateBudget(input: {
  currency: string;
  totalBudget: number;
  categoryBudgets: CategoryBudgets | Partial<Record<ExpenseCategory, number>>;
  totalSpent: number;
  spentByCategory: Map<ExpenseCategory, number>;
  wording?: EvaluationWording;
  /** Language the suggestions are written in (English when left out). */
  language?: Language;
}): EvaluationFigures {
  const wording = input.wording ?? 'monthly';

  const categories: CategoryEvaluation[] = Object.entries(input.categoryBudgets)
    .filter(([, amount]) => toMoneyNumber(amount) > 0)
    .map(([category, amount]) => {
      const budgetAmount = toMoneyNumber(amount);
      const spent = input.spentByCategory.get(category as ExpenseCategory) ?? 0;
      const percent = percentUsed(spent, budgetAmount);

      return {
        category: category as ExpenseCategory,
        budget: budgetAmount,
        spent,
        remaining: toMoneyNumber(budgetAmount - spent),
        percentUsed: percent,
        status: statusFor(percent),
      };
    })
    .sort((a, b) => b.percentUsed - a.percentUsed);

  const totalBudget = toMoneyNumber(input.totalBudget);
  const percent = percentUsed(input.totalSpent, totalBudget);
  const status = statusFor(percent);

  return {
    currency: input.currency,
    totalBudget,
    totalSpent: input.totalSpent,
    totalRemaining: toMoneyNumber(totalBudget - input.totalSpent),
    percentUsed: percent,
    status,
    categories,
    suggestions: buildSuggestions(status, percent, categories, wording, input.language ?? 'en'),
  };
}

function buildSuggestions(
  overallStatus: BudgetStatus,
  overallPercent: number,
  categories: CategoryEvaluation[],
  wording: EvaluationWording,
  language: Language,
): string[] {
  const suggestions: string[] = [];
  const fr = language === 'fr';
  const period = wording === 'weekly' ? (fr ? 'hebdomadaire' : 'weekly') : fr ? 'mensuel' : 'monthly';

  categories
    .filter((category) => category.status !== 'on-track')
    .forEach((category) => {
      const name = categoryLabel(language, category.category);

      if (category.status === 'over') {
        const overBy = Math.round(category.percentUsed - 100);
        suggestions.push(
          fr
            ? `Vous avez dépassé votre budget ${name} de ${overBy} %. Pensez à réduire vos dépenses dans cette catégorie.`
            : `You overspent on ${category.category} by ${overBy}%. Consider reducing spending there.`,
        );
      } else {
        const used = Math.round(category.percentUsed);
        suggestions.push(
          fr
            ? `Vous avez utilisé ${used} % de votre budget ${name}. Gardez un œil dessus.`
            : `You've used ${used}% of your ${category.category} budget. Keep an eye on it.`,
        );
      }
    });

  if (overallStatus === 'over') {
    const over = Math.round(overallPercent - 100);
    suggestions.push(
      fr ? `Vous dépassez de ${over} % votre budget ${period} global.` : `You're ${over}% over your overall ${period} budget.`,
    );
  } else if (overallStatus === 'warning') {
    const used = Math.round(overallPercent);
    suggestions.push(
      fr ? `Vous avez utilisé ${used} % de votre budget ${period} global.` : `You've used ${used}% of your overall ${period} budget.`,
    );
  }

  return suggestions;
}
