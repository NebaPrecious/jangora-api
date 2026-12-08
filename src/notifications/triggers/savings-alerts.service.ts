import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { DailySavingsPlan } from '../../savings/entities/daily-savings-plan.entity';
import { SavingsGoal } from '../../savings/entities/savings-goal.entity';
import { UserPreferencesService } from '../../user-preferences/user-preferences.service';
import { User } from '../../users/entities/user.entity';
import { NotificationType } from '../notification-types';
import { NotificationsService } from '../notifications.service';
import { goalAchievedText, streakText } from './notification-messages';

/** Savings streak lengths (in days) worth celebrating. */
export const STREAK_MILESTONES = [3, 7, 14, 30, 60, 100];

function addDays(dateText: string, days: number): string {
  const date = new Date(`${dateText}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

@Injectable()
export class SavingsAlertsService {
  constructor(
    @InjectRepository(SavingsGoal) private readonly goalsRepository: Repository<SavingsGoal>,
    @InjectRepository(DailySavingsPlan) private readonly plansRepository: Repository<DailySavingsPlan>,
    private readonly notificationsService: NotificationsService,
    private readonly userPreferencesService: UserPreferencesService,
  ) {}

  /** Congratulates the user once when a goal reaches its target. */
  async checkGoal(user: User, goalId: string): Promise<void> {
    const goal = await this.goalsRepository.findOne({ where: { id: goalId, userId: user.id } });

    if (!goal?.isCompleted) {
      return;
    }

    await this.notificationsService.notify(user, {
      type: NotificationType.GOAL_ACHIEVED,
      ...goalAchievedText(
        await this.userPreferencesService.getLanguageForUser(user),
        goal.name,
        Number(goal.targetAmount),
        goal.currency,
      ),
      route: `/savings/goals/${goal.id}`,
      dedupeKey: `goal:${goal.id}`,
    });
  }

  /** Celebrates the savings streak when it lands exactly on a milestone, once per streak. */
  async checkStreak(user: User): Promise<void> {
    const plan = await this.plansRepository.findOne({ where: { userId: user.id } });

    if (!plan?.lastSavedDate || !STREAK_MILESTONES.includes(plan.currentStreak)) {
      return;
    }

    const streakStart = addDays(plan.lastSavedDate, -(plan.currentStreak - 1));

    await this.notificationsService.notify(user, {
      type: NotificationType.SAVINGS_STREAK,
      ...streakText(await this.userPreferencesService.getLanguageForUser(user), plan.currentStreak),
      route: '/savings/daily',
      dedupeKey: `streak:${plan.currentStreak}:${streakStart}`,
    });
  }
}
