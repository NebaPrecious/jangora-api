import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { getLocalClock, getMonthRange, isValidTimeZone, startOfLocalDay } from '../../common/time-zone';
import { DailySavings } from '../../savings/entities/daily-savings.entity';
import { Expense } from '../../expenses/entities/expense.entity';
import { UserPreferencesService } from '../../user-preferences/user-preferences.service';
import { User } from '../../users/entities/user.entity';
import { NotificationType } from '../notification-types';
import { NotificationsService } from '../notifications.service';
import { formatMoney, monthName } from './format';
import { PeriodSummaryService } from './period-summary.service';

/** Local hours (24h clock) at which the scheduled notifications go out. */
export const SCHEDULE = {
  spendingReminderHour: 20,
  savingsNudgeHour: 19,
  weeklyDigestHour: 18,
  weeklyDigestWeekday: 6, // Saturday
  monthlyReportHour: 9,
} as const;

/** The month a report sent on the 1st of `clock`'s month is about: the one before. */
function reportMonthOf(clock: { year: number; month: number }): { year: number; month: number } {
  return clock.month === 1 ? { year: clock.year - 1, month: 12 } : { year: clock.year, month: clock.month - 1 };
}

function reportMonthKey(clock: { year: number; month: number }): string {
  const { year, month } = reportMonthOf(clock);
  return `${year}-${String(month).padStart(2, '0')}`;
}

const USERS_PER_BATCH = 500;
const MAX_REMEMBERED = 50_000;

/**
 * Sends the notifications that depend on the time of day: daily reminders, the weekly digest and the
 * monthly report. It runs every 15 minutes; a notification goes out the first time it runs during the
 * right local hour, and the dedupe key stops it repeating.
 */
@Injectable()
export class NotificationSchedulerService {
  private readonly logger = new Logger(NotificationSchedulerService.name);
  /** Jobs already handled this run of the API, so later checks in the same hour skip the queries. */
  private readonly handled = new Set<string>();

  constructor(
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @InjectRepository(Expense) private readonly expensesRepository: Repository<Expense>,
    @InjectRepository(DailySavings) private readonly savingsRepository: Repository<DailySavings>,
    private readonly notificationsService: NotificationsService,
    private readonly userPreferencesService: UserPreferencesService,
    private readonly periodSummaryService: PeriodSummaryService,
  ) {}

  @Cron('*/15 * * * *')
  async handleTick(): Promise<void> {
    try {
      await this.runDueNotifications();
    } catch (error) {
      this.logger.error(`Scheduled notifications failed: ${(error as Error).message}`);
    }
  }

  async runDueNotifications(now = new Date()): Promise<void> {
    if (this.handled.size > MAX_REMEMBERED) {
      this.handled.clear();
    }

    for (let skip = 0; ; skip += USERS_PER_BATCH) {
      const users = await this.usersRepository.find({
        where: { isActive: true },
        order: { id: 'ASC' },
        skip,
        take: USERS_PER_BATCH,
      });

      for (const user of users) {
        try {
          await this.processUser(user, now);
        } catch (error) {
          this.logger.warn(`Scheduled notifications failed for one user: ${(error as Error).message}`);
        }
      }

      if (users.length < USERS_PER_BATCH) {
        return;
      }
    }
  }

  private async processUser(user: User, now: Date): Promise<void> {
    const timeZone = isValidTimeZone(user.lastTimeZone) ? user.lastTimeZone : 'UTC';
    const clock = getLocalClock(now, timeZone);

    const due: Array<{ type: NotificationType; key: string; run: () => Promise<void> }> = [];

    if (clock.hour === SCHEDULE.spendingReminderHour) {
      due.push({
        type: NotificationType.DAILY_SPENDING_REMINDER,
        key: `daily-spending:${clock.date}`,
        run: () => this.sendSpendingReminder(user, timeZone, clock.date),
      });
    }

    if (clock.hour === SCHEDULE.savingsNudgeHour) {
      due.push({
        type: NotificationType.DAILY_SAVINGS_NUDGE,
        key: `daily-savings:${clock.date}`,
        run: () => this.sendSavingsNudge(user, clock.date),
      });
    }

    if (clock.weekday === SCHEDULE.weeklyDigestWeekday && clock.hour === SCHEDULE.weeklyDigestHour) {
      due.push({
        type: NotificationType.WEEKLY_DIGEST,
        key: `weekly:${clock.date}`,
        run: () => this.sendWeeklyDigest(user, timeZone, clock),
      });
    }

    if (clock.day === 1 && clock.hour === SCHEDULE.monthlyReportHour) {
      due.push({
        type: NotificationType.MONTHLY_REPORT,
        key: `monthly:${reportMonthKey(clock)}`,
        run: () => this.sendMonthlyReport(user, timeZone, clock, now),
      });
    }

    const pending = due.filter((job) => !this.handled.has(`${user.id}:${job.key}`));

    if (!pending.length) {
      return;
    }

    const settings = await this.userPreferencesService.getNotificationSettingsForUser(user);

    for (const job of pending) {
      if (!settings[job.type]) {
        continue;
      }

      await job.run();
      this.handled.add(`${user.id}:${job.key}`);
    }
  }

  private async sendSpendingReminder(user: User, timeZone: string, localDate: string): Promise<void> {
    const [year, month, day] = localDate.split('-').map(Number);
    const loggedToday = await this.expensesRepository
      .createQueryBuilder('expense')
      .where('expense.userId = :userId', { userId: user.id })
      .andWhere('expense.date >= :from', { from: startOfLocalDay(year, month, day, timeZone) })
      .andWhere('expense.date < :to', { to: startOfLocalDay(year, month, day + 1, timeZone) })
      .getExists();

    if (loggedToday) {
      return;
    }

    await this.notificationsService.notify(user, {
      type: NotificationType.DAILY_SPENDING_REMINDER,
      title: "Log today's spending",
      body: "Add today's expenses now so your budget and balance stay accurate.",
      route: '/expenses/add',
      dedupeKey: `daily-spending:${localDate}`,
    });
  }

  private async sendSavingsNudge(user: User, localDate: string): Promise<void> {
    const savedToday = await this.savingsRepository.exists({ where: { userId: user.id, date: localDate } });

    if (savedToday) {
      return;
    }

    await this.notificationsService.notify(user, {
      type: NotificationType.DAILY_SAVINGS_NUDGE,
      title: 'Time to save',
      body: 'Put a little into your savings today to keep your streak going.',
      route: '/savings/add',
      dedupeKey: `daily-savings:${localDate}`,
    });
  }

  private async sendWeeklyDigest(
    user: User,
    timeZone: string,
    clock: ReturnType<typeof getLocalClock>,
  ): Promise<void> {
    const currency = await this.preferredCurrency(user);
    const from = startOfLocalDay(clock.year, clock.month, clock.day - 6, timeZone);
    const to = startOfLocalDay(clock.year, clock.month, clock.day + 1, timeZone);
    const summary = await this.periodSummaryService.summarise(user, from, to, currency);

    if (!summary.expenseCount && !summary.income) {
      return;
    }

    const parts = [
      summary.expenseCount
        ? `You spent ${formatMoney(summary.spent, currency)} across ${summary.expenseCount} ${
            summary.expenseCount === 1 ? 'expense' : 'expenses'
          }${summary.topCategory ? `, mostly on ${summary.topCategory}` : ''}`
        : 'You logged no spending',
      summary.income ? `earned ${formatMoney(summary.income, currency)}` : '',
    ].filter(Boolean);

    await this.notificationsService.notify(user, {
      type: NotificationType.WEEKLY_DIGEST,
      title: 'Your week in money',
      body: `${parts.join(' and ')} this week.`,
      route: '/transactions',
      dedupeKey: `weekly:${clock.date}`,
    });
  }

  private async sendMonthlyReport(
    user: User,
    timeZone: string,
    clock: ReturnType<typeof getLocalClock>,
    now: Date,
  ): Promise<void> {
    const currency = await this.preferredCurrency(user);
    const range = getMonthRange(now, timeZone);
    const summary = await this.periodSummaryService.summarise(user, range.previous, range.start, currency);

    if (!summary.expenseCount && !summary.income) {
      return;
    }

    const name = monthName(reportMonthOf(clock).month);
    const earned = summary.income ? `you earned ${formatMoney(summary.income, currency)}` : '';
    const spent = summary.expenseCount
      ? `${earned ? 'and ' : 'you '}spent ${formatMoney(summary.spent, currency)}${
          summary.topCategory ? `, mostly on ${summary.topCategory}` : ''
        }`
      : '';

    await this.notificationsService.notify(user, {
      type: NotificationType.MONTHLY_REPORT,
      title: `Your ${name} report`,
      body: `In ${name}, ${[earned, spent].filter(Boolean).join(' ')}.`,
      route: '/transactions',
      dedupeKey: `monthly:${reportMonthKey(clock)}`,
    });
  }

  private async preferredCurrency(user: User): Promise<string> {
    const preferences = await this.userPreferencesService.findByUser(user);
    return (preferences?.preferredCurrency || 'XAF').toUpperCase();
  }
}
