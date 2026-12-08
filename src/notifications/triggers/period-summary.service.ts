import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { toMoneyNumber } from '../../common/input-validators';
import { Expense } from '../../expenses/entities/expense.entity';
import { Income } from '../../income/entities/income.entity';
import { User } from '../../users/entities/user.entity';

export interface PeriodSummary {
  spent: number;
  expenseCount: number;
  income: number;
  /** The category with the most spending, or null when nothing was spent. */
  topCategory: string | null;
}

/** Totals for a stretch of time in one currency, used by the weekly digest and monthly report. */
@Injectable()
export class PeriodSummaryService {
  constructor(
    @InjectRepository(Expense) private readonly expensesRepository: Repository<Expense>,
    @InjectRepository(Income) private readonly incomeRepository: Repository<Income>,
  ) {}

  /** `from` is included, `to` is not. */
  async summarise(user: User, from: Date, to: Date, currency: string): Promise<PeriodSummary> {
    const [byCategory, income] = await Promise.all([
      this.expensesRepository
        .createQueryBuilder('expense')
        .select('expense.category', 'category')
        .addSelect('COALESCE(SUM(expense.amount), 0)', 'total')
        .addSelect('COUNT(*)', 'count')
        .where('expense.userId = :userId', { userId: user.id })
        .andWhere('expense.currency = :currency', { currency })
        .andWhere('expense.date >= :from', { from })
        .andWhere('expense.date < :to', { to })
        .groupBy('expense.category')
        .orderBy('total', 'DESC')
        .getRawMany<{ category: string; total: string; count: string }>(),
      this.incomeRepository
        .createQueryBuilder('income')
        .select('COALESCE(SUM(income.amount), 0)', 'total')
        .where('income.userId = :userId', { userId: user.id })
        .andWhere('income.currency = :currency', { currency })
        .andWhere('income.date >= :from', { from })
        .andWhere('income.date < :to', { to })
        .getRawOne<{ total: string }>(),
    ]);

    return {
      spent: toMoneyNumber(byCategory.reduce((sum, row) => sum + Number(row.total), 0)),
      expenseCount: byCategory.reduce((sum, row) => sum + Number(row.count), 0),
      income: toMoneyNumber(income?.total),
      topCategory: byCategory[0]?.category ?? null,
    };
  }
}
