import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';

import { DEFAULT_TIME_ZONE, getLocalClock, startOfLocalDay } from '../common/time-zone';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { User } from '../users/entities/user.entity';
import { DailySavings } from './entities/daily-savings.entity';
import { DailySavingsPlan } from './entities/daily-savings-plan.entity';
import { SavingsGoal } from './entities/savings-goal.entity';
import {
  Badge,
  computeStreak,
  DEFAULT_STREAK_FREQUENCY,
  evaluateBadges,
  nextMilestoneFor,
  parseDateKey,
  STREAK_FREQUENCIES,
  StreakFrequency,
  StreakPeriod,
} from './streak';

export interface StreakSummary {
  frequency: StreakFrequency;
  targetAmount: number;
  currency: string;
  currentStreak: number;
  longestStreak: number;
  freezesAvailable: number;
  savedThisPeriod: boolean;
  /** True when the streak is alive, the current period is not saved yet and it ends within 24 hours. */
  atRisk: boolean;
  /** Last moment of the current period (ISO), e.g. 23:59:59.999 local time on Sunday for a weekly plan. */
  periodEndsAt: string;
  nextMilestone: number | null;
  history: StreakPeriod[];
  badges: Badge[];
}

export interface StreakPlanInput {
  frequency: StreakFrequency;
  /** Fixed 2-decimal string, "0.00" when no target. */
  targetAmount: string;
}

const UNIQUE_VIOLATION = '23505';
const AT_RISK_WITHIN_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class StreakService {
  constructor(
    @InjectRepository(DailySavingsPlan) private readonly plansRepository: Repository<DailySavingsPlan>,
    @InjectRepository(DailySavings) private readonly entriesRepository: Repository<DailySavings>,
    @InjectRepository(SavingsGoal) private readonly goalsRepository: Repository<SavingsGoal>,
    private readonly userPreferencesService: UserPreferencesService,
  ) {}

  async getSummaryForUser(user: User, now = new Date(), timeZone = DEFAULT_TIME_ZONE): Promise<StreakSummary> {
    const plan = await this.plansRepository.findOne({ where: { userId: user.id } });
    return this.buildSummary(user, plan, now, timeZone);
  }

  /** Saves the rhythm and target. Choosing a different rhythm starts a new streak today; badges are kept. */
  async savePlanForUser(
    user: User,
    input: StreakPlanInput,
    now = new Date(),
    timeZone = DEFAULT_TIME_ZONE,
  ): Promise<StreakSummary> {
    const plan = await this.getOrCreatePlan(user);
    const changes: Partial<DailySavingsPlan> = {
      streakFrequency: input.frequency,
      streakTargetAmount: input.targetAmount,
    };

    if (input.frequency !== this.frequencyOf(plan)) {
      changes.streakStartedOn = getLocalClock(now, timeZone).date;
    }

    // Only the streak columns are written, so a saving recorded at the same moment is not overwritten.
    await this.plansRepository.update({ id: plan.id }, changes);

    return this.buildSummary(user, Object.assign(plan, changes), now, timeZone);
  }

  private async buildSummary(
    user: User,
    plan: DailySavingsPlan | null,
    now: Date,
    timeZone: string,
  ): Promise<StreakSummary> {
    const frequency = this.frequencyOf(plan);
    const today = getLocalClock(now, timeZone).date;

    const [savedDates, goals, preferences] = await Promise.all([
      this.savedDates(user, today),
      this.goalsRepository.find({
        where: { userId: user.id },
        select: { id: true, isCompleted: true, currentAmount: true, targetAmount: true },
      }),
      this.userPreferencesService.getForUser(user),
    ]);

    const streak = computeStreak({
      frequency,
      today,
      savedDates,
      trackingStart: user.createdAt ? getLocalClock(new Date(user.createdAt), timeZone).date : today,
      planStart: plan?.streakStartedOn ?? null,
    });

    const targetAmount = Number(Number(plan?.streakTargetAmount ?? 0).toFixed(2));
    const { badges, newlyUnlocked } = evaluateBadges(
      {
        frequency,
        hasSaved: savedDates.length > 0,
        planSaved: !!plan?.streakFrequency,
        planWithTarget: !!plan?.streakFrequency && targetAmount > 0,
        longestStreak: streak.longestStreak,
        freezesAvailable: streak.freezesAvailable,
        freezeUsed: streak.freezeUsed,
        goalCompleted: goals.some((goal) => goal.isCompleted),
        bestGoalProgress: Math.max(
          0,
          ...goals.map((goal) => (Number(goal.targetAmount) > 0 ? Number(goal.currentAmount) / Number(goal.targetAmount) : 0)),
        ),
      },
      plan?.streakBadges ?? {},
      now,
    );

    if (Object.keys(newlyUnlocked).length) {
      await this.rememberBadges(user, plan, newlyUnlocked);
    }

    const next = parseDateKey(streak.nextPeriodStart);
    const periodEnd = new Date(startOfLocalDay(next.year, next.month, next.day, timeZone).getTime() - 1);

    return {
      frequency,
      targetAmount,
      currency: (preferences.preferredCurrency || 'XAF').toUpperCase(),
      currentStreak: streak.currentStreak,
      longestStreak: streak.longestStreak,
      freezesAvailable: streak.freezesAvailable,
      savedThisPeriod: streak.savedThisPeriod,
      atRisk:
        !streak.savedThisPeriod && streak.currentStreak > 0 && periodEnd.getTime() - now.getTime() <= AT_RISK_WITHIN_MS,
      periodEndsAt: periodEnd.toISOString(),
      nextMilestone: nextMilestoneFor(frequency, streak.currentStreak),
      history: streak.history,
      badges,
    };
  }

  /** Local dates (up to today) with at least one saving: goal deposits and daily savings both count. */
  private async savedDates(user: User, today: string): Promise<string[]> {
    const rows = await this.entriesRepository
      .createQueryBuilder('entry')
      .select(`DISTINCT to_char(entry.date, 'YYYY-MM-DD')`, 'date')
      .where('entry.userId = :userId', { userId: user.id })
      .andWhere('entry.amount > 0')
      .andWhere('entry.date <= :today', { today })
      .getRawMany<{ date: string }>();

    return rows.map((row) => row.date);
  }

  private async rememberBadges(user: User, plan: DailySavingsPlan | null, unlocked: Record<string, string>): Promise<void> {
    const target = plan ?? (await this.getOrCreatePlan(user));
    target.streakBadges = { ...(target.streakBadges ?? {}), ...unlocked };
    await this.plansRepository.update({ id: target.id }, { streakBadges: target.streakBadges });
  }

  private frequencyOf(plan: DailySavingsPlan | null): StreakFrequency {
    const saved = plan?.streakFrequency as StreakFrequency | null | undefined;
    return saved && STREAK_FREQUENCIES.includes(saved) ? saved : DEFAULT_STREAK_FREQUENCY;
  }

  /** The user's savings plan row (shared with the daily savings plan), created with defaults when missing. */
  private async getOrCreatePlan(user: User): Promise<DailySavingsPlan> {
    const existing = await this.plansRepository.findOne({ where: { userId: user.id } });

    if (existing) {
      return existing;
    }

    try {
      return await this.plansRepository.save(
        this.plansRepository.create({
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
    } catch (error) {
      // Another request created the row first.
      if (error instanceof QueryFailedError && (error as QueryFailedError & { code?: string }).code === UNIQUE_VIOLATION) {
        const created = await this.plansRepository.findOne({ where: { userId: user.id } });
        if (created) return created;
      }

      throw error;
    }
  }
}
