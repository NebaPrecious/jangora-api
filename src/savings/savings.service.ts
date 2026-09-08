import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { User } from '../users/entities/user.entity';
import { DailySavings } from './entities/daily-savings.entity';
import { DailySavingsPlan } from './entities/daily-savings-plan.entity';
import { SavingsGoal } from './entities/savings-goal.entity';

export interface SavingsGoalInput {
  name?: string;
  targetAmount?: string;
  currentAmount?: string;
  currency?: string;
  targetDate?: string | null;
  isCompleted?: boolean;
}

export interface SavingsDepositInput {
  goalId?: string | null;
  amount: string;
  currency: string;
  date: string;
  note: string | null;
}

export interface DailySavingsPlanInput {
  isEnabled?: boolean;
  dailyTargetAmount?: string;
  currency?: string;
  reminderTime?: string | null;
}

@Injectable()
export class SavingsService {
  constructor(
    @InjectRepository(SavingsGoal)
    private readonly goalsRepository: Repository<SavingsGoal>,
    @InjectRepository(DailySavings)
    private readonly dailySavingsRepository: Repository<DailySavings>,
    @InjectRepository(DailySavingsPlan)
    private readonly dailySavingsPlansRepository: Repository<DailySavingsPlan>,
    private readonly dataSource: DataSource,
  ) {}

  async createGoalForUser(user: User, input: Required<Omit<SavingsGoalInput, 'currentAmount' | 'isCompleted'>>): Promise<SavingsGoal> {
    const goal = this.goalsRepository.create({
      user,
      userId: user.id,
      name: input.name,
      targetAmount: input.targetAmount,
      currentAmount: '0.00',
      currency: input.currency,
      targetDate: input.targetDate,
      isCompleted: false,
    });

    return this.goalsRepository.save(goal);
  }

  async findGoalsForUser(user: User): Promise<SavingsGoal[]> {
    return this.goalsRepository.find({
      where: { userId: user.id },
      order: { isCompleted: 'ASC', createdAt: 'DESC' },
    });
  }

  async findGoalForUser(user: User, id: string): Promise<SavingsGoal> {
    const goal = await this.goalsRepository.findOne({ where: { id, userId: user.id } });

    if (!goal) {
      throw new NotFoundException('Savings goal was not found.');
    }

    return goal;
  }

  async updateGoalForUser(user: User, id: string, input: SavingsGoalInput): Promise<SavingsGoal> {
    const goal = await this.findGoalForUser(user, id);

    if (input.name !== undefined) goal.name = input.name;
    if (input.targetAmount !== undefined) goal.targetAmount = input.targetAmount;
    if (input.currentAmount !== undefined) goal.currentAmount = input.currentAmount;
    if (input.currency !== undefined) goal.currency = input.currency;
    if (input.targetDate !== undefined) goal.targetDate = input.targetDate;
    if (input.isCompleted !== undefined) goal.isCompleted = input.isCompleted;

    goal.isCompleted = goal.isCompleted || this.toMoneyNumber(goal.currentAmount) >= this.toMoneyNumber(goal.targetAmount);

    return this.goalsRepository.save(goal);
  }

  async deleteGoalForUser(user: User, id: string): Promise<void> {
    const result = await this.goalsRepository.delete({ id, userId: user.id });

    if (!result.affected) {
      throw new NotFoundException('Savings goal was not found.');
    }
  }

  async addDepositForUser(user: User, goalId: string, input: SavingsDepositInput): Promise<{ goal: SavingsGoal; entry: DailySavings }> {
    return this.dataSource.transaction(async (manager) => {
      const goal = await manager.getRepository(SavingsGoal).findOne({
        where: { id: goalId, userId: user.id },
        lock: { mode: 'pessimistic_write' },
      });

      if (!goal) {
        throw new NotFoundException('Savings goal was not found.');
      }

      const currentAmount = this.toMoneyNumber(goal.currentAmount);
      const depositAmount = this.toMoneyNumber(input.amount);
      goal.currentAmount = this.toMoneyString(currentAmount + depositAmount);
      goal.isCompleted = this.toMoneyNumber(goal.currentAmount) >= this.toMoneyNumber(goal.targetAmount);

      const entry = manager.getRepository(DailySavings).create({
        user,
        userId: user.id,
        goal,
        goalId: goal.id,
        amount: input.amount,
        currency: input.currency,
        date: input.date,
        note: input.note,
      });

      const savedEntry = await manager.getRepository(DailySavings).save(entry);
      const savedGoal = await manager.getRepository(SavingsGoal).save(goal);
      await this.refreshDailyPlanStreaks(user, manager.getRepository(DailySavingsPlan), manager.getRepository(DailySavings));

      return { goal: savedGoal, entry: savedEntry };
    });
  }

  async completeGoalForUser(user: User, id: string): Promise<SavingsGoal> {
    const goal = await this.findGoalForUser(user, id);
    goal.isCompleted = true;
    return this.goalsRepository.save(goal);
  }

  async createDailySavingsForUser(user: User, input: SavingsDepositInput): Promise<DailySavings> {
    let goal: SavingsGoal | null = null;

    if (input.goalId) {
      goal = await this.findGoalForUser(user, input.goalId);
    }

    const entry = this.dailySavingsRepository.create({
      user,
      userId: user.id,
      goal,
      goalId: goal?.id ?? null,
      amount: input.amount,
      currency: input.currency,
      date: input.date,
      note: input.note,
    });

    const saved = await this.dailySavingsRepository.save(entry);
    await this.refreshDailyPlanStreaks(user);
    return saved;
  }

  async upsertDailyPlanForUser(user: User, input: DailySavingsPlanInput): Promise<DailySavingsPlan> {
    const existing = await this.getOrCreateDailyPlan(user);

    if (input.isEnabled !== undefined) existing.isEnabled = input.isEnabled;
    if (input.dailyTargetAmount !== undefined) existing.dailyTargetAmount = input.dailyTargetAmount;
    if (input.currency !== undefined) existing.currency = input.currency;
    if (input.reminderTime !== undefined) existing.reminderTime = input.reminderTime;

    return this.dailySavingsPlansRepository.save(existing);
  }

  async getDailySavingsForUser(user: User) {
    const [plan, entries] = await Promise.all([
      this.getOrCreateDailyPlan(user),
      this.dailySavingsRepository.find({
        where: { userId: user.id },
        order: { date: 'DESC', createdAt: 'DESC' },
        take: 60,
      }),
    ]);

    return {
      plan,
      entries,
      todaySaved: entries.some((entry) => entry.date === this.toDateOnly(new Date())),
    };
  }

  async getSummaryForUser(user: User) {
    const [goals, recentSavings, overTimeRows, generalSavings, plan] = await Promise.all([
      this.findGoalsForUser(user),
      this.dailySavingsRepository.find({
        where: { userId: user.id },
        order: { date: 'DESC', createdAt: 'DESC' },
        take: 5,
      }),
      this.dailySavingsRepository
        .createQueryBuilder('entry')
        .select('entry.date', 'date')
        .addSelect('COALESCE(SUM(entry.amount), 0)', 'total')
        .where('entry.userId = :userId', { userId: user.id })
        .groupBy('entry.date')
        .orderBy('entry.date', 'ASC')
        .limit(30)
        .getRawMany<{ date: string; total: string }>(),
      this.dailySavingsRepository
        .createQueryBuilder('entry')
        .select('COALESCE(SUM(entry.amount), 0)', 'total')
        .where('entry.userId = :userId', { userId: user.id })
        .andWhere('entry.goalId IS NULL')
        .getRawOne<{ total: string }>(),
      this.getOrCreateDailyPlan(user),
    ]);

    const totalSaved =
      goals.reduce((sum, goal) => sum + this.toMoneyNumber(goal.currentAmount), 0) +
      this.toMoneyNumber(generalSavings?.total);
    const completedGoals = goals.filter((goal) => goal.isCompleted).length;
    const activeGoals = goals.length - completedGoals;

    return {
      totalSaved: this.toMoneyNumber(totalSaved),
      activeGoals,
      completedGoals,
      goalCompletionRate: goals.length === 0 ? 0 : Math.round((completedGoals / goals.length) * 100),
      recentSavings,
      savingsOverTime: overTimeRows.map((row) => ({
        date: row.date,
        total: this.toMoneyNumber(row.total),
      })),
      plan,
    };
  }

  private async getOrCreateDailyPlan(user: User): Promise<DailySavingsPlan> {
    const existing = await this.dailySavingsPlansRepository.findOne({ where: { userId: user.id } });

    if (existing) {
      return existing;
    }

    return this.dailySavingsPlansRepository.save(
      this.dailySavingsPlansRepository.create({
        user,
        userId: user.id,
        currency: 'XAF',
        dailyTargetAmount: '0.00',
        isEnabled: false,
        reminderTime: null,
        currentStreak: 0,
        longestStreak: 0,
        lastSavedDate: null,
      }),
    );
  }

  private async refreshDailyPlanStreaks(
    user: User,
    plansRepository = this.dailySavingsPlansRepository,
    entriesRepository = this.dailySavingsRepository,
  ): Promise<void> {
    const plan = await plansRepository.findOne({ where: { userId: user.id } });

    if (!plan) {
      return;
    }

    const entries = await entriesRepository.find({
      where: { userId: user.id },
      order: { date: 'DESC' },
    });
    const uniqueDates = Array.from(new Set(entries.map((entry) => entry.date))).sort().reverse();

    plan.lastSavedDate = uniqueDates[0] ?? null;
    plan.currentStreak = this.calculateCurrentStreak(uniqueDates);
    plan.longestStreak = this.calculateLongestStreak(uniqueDates);

    await plansRepository.save(plan);
  }

  private calculateCurrentStreak(dates: string[]): number {
    if (dates.length === 0) {
      return 0;
    }

    const dateSet = new Set(dates);
    const today = this.toDateOnly(new Date());
    const yesterday = this.addDays(today, -1);
    let cursor = dateSet.has(today) ? today : dateSet.has(yesterday) ? yesterday : '';
    let streak = 0;

    while (cursor && dateSet.has(cursor)) {
      streak += 1;
      cursor = this.addDays(cursor, -1);
    }

    return streak;
  }

  private calculateLongestStreak(dates: string[]): number {
    const sorted = [...dates].sort();
    let longest = 0;
    let current = 0;
    let previous = '';

    sorted.forEach((date) => {
      current = previous && this.addDays(previous, 1) === date ? current + 1 : 1;
      longest = Math.max(longest, current);
      previous = date;
    });

    return longest;
  }

  private addDays(dateText: string, days: number): string {
    const date = new Date(`${dateText}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return this.toDateOnly(date);
  }

  private toDateOnly(date: Date): string {
    return date.toISOString().slice(0, 10);
  }

  private toMoneyNumber(value: string | number | null | undefined): number {
    return Number(Number(value ?? 0).toFixed(2));
  }

  private toMoneyString(value: string | number): string {
    return this.toMoneyNumber(value).toFixed(2);
  }
}
