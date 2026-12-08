import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder, ObjectLiteral } from 'typeorm';

import { toMoneyNumber } from '../common/input-validators';
import { DEFAULT_TIME_ZONE, getMonthRange } from '../common/time-zone';
import { Expense } from '../expenses/entities/expense.entity';
import { Income } from '../income/entities/income.entity';
import { DailySavings } from '../savings/entities/daily-savings.entity';
import { SavingsGoal } from '../savings/entities/savings-goal.entity';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { User } from '../users/entities/user.entity';

export interface CurrencyBalance {
  currency: string;
  income: number;
  expenses: number;
  savings: number;
  /** income − expenses − savings, all time */
  available: number;
  incomeThisMonth: number;
  expensesThisMonth: number;
}

export interface BalanceOverview {
  preferredCurrency: string;
  /** Always contains the preferred currency first, then any other currency the user has used. */
  balances: CurrencyBalance[];
}

type TotalsByCurrency = Map<string, number>;

@Injectable()
export class BalanceService {
  constructor(
    @InjectRepository(Income) private readonly incomeRepository: Repository<Income>,
    @InjectRepository(Expense) private readonly expensesRepository: Repository<Expense>,
    @InjectRepository(SavingsGoal) private readonly goalsRepository: Repository<SavingsGoal>,
    @InjectRepository(DailySavings) private readonly savingsEntriesRepository: Repository<DailySavings>,
    private readonly userPreferencesService: UserPreferencesService,
  ) {}

  async getOverviewForUser(user: User, now = new Date(), timeZone = DEFAULT_TIME_ZONE): Promise<BalanceOverview> {
    const { start: monthStart, next: nextMonthStart } = getMonthRange(now, timeZone);

    const [preferences, income, expenses, goalSavings, looseSavings, incomeThisMonth, expensesThisMonth] =
      await Promise.all([
        this.userPreferencesService.getForUser(user),
        this.sumByCurrency(this.incomeRepository.createQueryBuilder('row'), user),
        this.sumByCurrency(this.expensesRepository.createQueryBuilder('row'), user),
        // Money inside goals is the goal's currentAmount (deposits add to it).
        this.sumByCurrency(this.goalsRepository.createQueryBuilder('row'), user, 'currentAmount'),
        // Savings entries not tied to a goal are counted on their own.
        this.sumByCurrency(
          this.savingsEntriesRepository.createQueryBuilder('row').andWhere('row.goalId IS NULL'),
          user,
        ),
        this.sumByCurrency(this.monthOnly(this.incomeRepository.createQueryBuilder('row'), monthStart, nextMonthStart), user),
        this.sumByCurrency(
          this.monthOnly(this.expensesRepository.createQueryBuilder('row'), monthStart, nextMonthStart),
          user,
        ),
      ]);

    const preferredCurrency = (preferences.preferredCurrency || 'XAF').toUpperCase();
    const currencies = new Set<string>([preferredCurrency]);
    [income, expenses, goalSavings, looseSavings].forEach((totals) => totals.forEach((_, code) => currencies.add(code)));

    const balances = [...currencies].map((currency) => {
      const incomeTotal = income.get(currency) ?? 0;
      const expenseTotal = expenses.get(currency) ?? 0;
      const savingsTotal = (goalSavings.get(currency) ?? 0) + (looseSavings.get(currency) ?? 0);

      return {
        currency,
        income: toMoneyNumber(incomeTotal),
        expenses: toMoneyNumber(expenseTotal),
        savings: toMoneyNumber(savingsTotal),
        available: toMoneyNumber(incomeTotal - expenseTotal - savingsTotal),
        incomeThisMonth: toMoneyNumber(incomeThisMonth.get(currency) ?? 0),
        expensesThisMonth: toMoneyNumber(expensesThisMonth.get(currency) ?? 0),
      };
    });

    return { preferredCurrency, balances };
  }

  private monthOnly<T extends ObjectLiteral>(query: SelectQueryBuilder<T>, from: Date, to: Date): SelectQueryBuilder<T> {
    return query.andWhere('row.date >= :from', { from }).andWhere('row.date < :to', { to });
  }

  private async sumByCurrency<T extends ObjectLiteral>(
    query: SelectQueryBuilder<T>,
    user: User,
    amountColumn = 'amount',
  ): Promise<TotalsByCurrency> {
    const rows = await query
      .select('row.currency', 'currency')
      .addSelect(`COALESCE(SUM(row.${amountColumn}), 0)`, 'total')
      .andWhere('row.userId = :userId', { userId: user.id })
      .groupBy('row.currency')
      .getRawMany<{ currency: string; total: string }>();

    return new Map(rows.map((row) => [row.currency.toUpperCase(), toMoneyNumber(row.total)]));
  }
}
