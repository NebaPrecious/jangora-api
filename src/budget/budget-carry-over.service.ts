import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { DEFAULT_TIME_ZONE, getMonthRange, startOfLocalDay } from '../common/time-zone';
import { ExpensesService } from '../expenses/expenses.service';
import { DailySavings } from '../savings/entities/daily-savings.entity';
import { User } from '../users/entities/user.entity';
import { toMoneyNumber } from './budget-evaluation';
import { BudgetService } from './budget.service';
import { Budget } from './entities/budget.entity';

export interface CarryOverOffer {
  /** True when last month had a budget with carry-over on, money left over, and no answer yet. */
  available: boolean;
  currency: string;
  /** The month the leftover belongs to (the previous month). */
  month: number;
  year: number;
  totalBudget: number;
  spent: number;
  /** What would move to savings. */
  amount: number;
}

const NOTHING_TO_MOVE = 'There is no unused budget to move to savings.';

function monthName(month: number): string {
  return new Date(Date.UTC(2000, month - 1, 1)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
}

/**
 * "Carry-over": with the switch on in Budget setup, the month after a budget offers to move what was left
 * unspent into savings. Nothing moves until the user says so.
 */
@Injectable()
export class BudgetCarryOverService {
  constructor(
    @InjectRepository(Budget) private readonly budgetRepository: Repository<Budget>,
    private readonly budgetService: BudgetService,
    private readonly expensesService: ExpensesService,
  ) {}

  async getOffer(user: User, now = new Date(), timeZone = DEFAULT_TIME_ZONE, currencyInput?: string): Promise<CarryOverOffer> {
    const currency = await this.budgetService.resolveCurrency(user, currencyInput);
    const { year, month } = this.previousMonth(now, timeZone);
    const budget = await this.budgetRepository.findOne({ where: { userId: user.id, currency, year, month } });

    return this.buildOffer(user, budget, currency, year, month, timeZone, now);
  }

  /** Adds the unused amount to general savings, dated the last day of that month, and closes the offer. */
  async moveToSavings(
    user: User,
    now = new Date(),
    timeZone = DEFAULT_TIME_ZONE,
    currencyInput?: string,
  ): Promise<{ amount: number; currency: string }> {
    const currency = await this.budgetService.resolveCurrency(user, currencyInput);
    const { year, month } = this.previousMonth(now, timeZone);

    return this.budgetRepository.manager.transaction(async (manager) => {
      // Locked until the savings entry exists, so tapping twice (or two devices) moves the money once.
      const budget = await manager.findOne(Budget, {
        where: { userId: user.id, currency, year, month },
        lock: { mode: 'pessimistic_write' },
      });
      const offer = await this.buildOffer(user, budget, currency, year, month, timeZone, now);

      if (!budget || !offer.available) {
        throw new BadRequestException(NOTHING_TO_MOVE);
      }

      const lastDay = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);

      await manager.save(
        manager.create(DailySavings, {
          userId: user.id,
          goalId: null,
          date: lastDay,
          amount: offer.amount.toFixed(2),
          currency,
          note: `Unused budget from ${monthName(month)} ${year}`,
        }),
      );

      budget.carryOverResolvedAt = new Date();
      budget.carryOverMovedAmount = offer.amount.toFixed(2);
      await manager.save(budget);

      return { amount: offer.amount, currency };
    });
  }

  /** "Not now": closes the offer without moving anything. */
  async dismiss(user: User, now = new Date(), timeZone = DEFAULT_TIME_ZONE, currencyInput?: string): Promise<void> {
    const currency = await this.budgetService.resolveCurrency(user, currencyInput);
    const { year, month } = this.previousMonth(now, timeZone);
    const budget = await this.budgetRepository.findOne({ where: { userId: user.id, currency, year, month } });

    if (budget && !budget.carryOverResolvedAt) {
      budget.carryOverResolvedAt = new Date();
      await this.budgetRepository.save(budget);
    }
  }

  private previousMonth(now: Date, timeZone: string): { year: number; month: number } {
    const { year, month } = getMonthRange(now, timeZone);
    return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
  }

  private async buildOffer(
    user: User,
    budget: Budget | null,
    currency: string,
    year: number,
    month: number,
    timeZone: string,
    now: Date,
  ): Promise<CarryOverOffer> {
    const none: CarryOverOffer = { available: false, currency, month, year, totalBudget: 0, spent: 0, amount: 0 };

    if (!budget || !budget.carryOverEnabled || budget.carryOverResolvedAt) {
      return none;
    }

    const totalBudget = toMoneyNumber(budget.totalBudget);

    if (totalBudget <= 0) {
      return none;
    }

    const current = getMonthRange(now, timeZone);
    const spending = await this.expensesService.getSpendingForPeriod(
      user,
      startOfLocalDay(year, month, 1, timeZone),
      current.start,
      currency,
    );
    const amount = toMoneyNumber(totalBudget - spending.total);

    return { available: amount > 0, currency, month, year, totalBudget, spent: spending.total, amount: Math.max(amount, 0) };
  }
}
