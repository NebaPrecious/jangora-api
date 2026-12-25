import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { getLocalClock, getMonthRange, isValidTimeZone, startOfLocalDay } from '../../common/time-zone';
import { DailySavings } from '../../savings/entities/daily-savings.entity';
import { Expense } from '../../expenses/entities/expense.entity';
import { UserPreferencesService } from '../../user-preferences/user-preferences.service';
import { User } from '../../users/entities/user.entity';
import {
  DEFAULT_NOTIFICATION_SCHEDULE,
  isWithinQuietHours,
  minutesOfDay,
  NotificationSchedule,
  NotificationType,
} from '../notification-types';
import { NotificationsService } from '../notifications.service';
import { monthName } from './format';
import { monthlyReportText, savingsNudgeText, spendingReminderText, weeklyDigestText } from './notification-messages';
import { PeriodSummaryService } from './period-summary.service';

/**
 * Local times (24h clock) of the reports. The daily reminders use the times the user chose in their
 * notification settings (20:00 and 19:00 by default).
 */
export const SCHEDULE = {
  weeklyDigestTime: '18:00',
  weeklyDigestWeekday: 6, // Saturday
  monthlyReportTime: '09:00',
} as const;

/** A notification can go out during this many minutes from its time (the job runs every 15 minutes). */
export const SEND_WINDOW_MINUTES = 60;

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
 * Sends the notifications that depend on the time of day: daily reminders (at the user's chosen times),
 * the weekly digest and the monthly report. It runs every 15 minutes; a notification goes out the first
 * time it runs within an hour after its local time, and the dedupe key stops it repeating. Nothing is
 * sent during the user's quiet hours: a time inside them moves to when they end, as the app does.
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

      const schedules = await this.loadSchedules(users);

      for (const user of users) {
        try {
          await this.processUser(user, now, schedules.get(user.id) ?? DEFAULT_NOTIFICATION_SCHEDULE);
        } catch (error) {
          this.logger.warn(`Scheduled notifications failed for one user: ${(error as Error).message}`);
        }
      }

      if (users.length < USERS_PER_BATCH) {
        return;
      }
    }
  }

  private async loadSchedules(users: User[]): Promise<Map<string, NotificationSchedule>> {
    try {
      return await this.userPreferencesService.getNotificationSchedulesForUsers(users.map((user) => user.id));
    } catch (error) {
      this.logger.warn(`Could not read notification times, using the defaults: ${(error as Error).message}`);
      return new Map();
    }
  }

  private async processUser(user: User, now: Date, schedule: NotificationSchedule): Promise<void> {
    const timeZone = isValidTimeZone(user.lastTimeZone) ? user.lastTimeZone : 'UTC';
    const clock = getLocalClock(now, timeZone);
    const minutes = clock.hour * 60 + clock.minute;

    // Nothing goes out during quiet hours; anything due then is sent when they end.
    if (isWithinQuietHours(minutes, schedule)) {
      return;
    }

    const isDue = (time: string) => {
      const at = minutesOfDay(isWithinQuietHours(minutesOfDay(time), schedule) ? schedule.quietHoursEnd : time);
      return minutes >= at && minutes < at + SEND_WINDOW_MINUTES;
    };

    const due: Array<{ type: NotificationType; key: string; run: () => Promise<void> }> = [];

    if (isDue(schedule.dailySpendingTime)) {
      due.push({
        type: NotificationType.DAILY_SPENDING_REMINDER,
        key: `daily-spending:${clock.date}`,
        run: () => this.sendSpendingReminder(user, timeZone, clock.date),
      });
    }

    if (isDue(schedule.dailySavingsTime)) {
      due.push({
        type: NotificationType.DAILY_SAVINGS_NUDGE,
        key: `daily-savings:${clock.date}`,
        run: () => this.sendSavingsNudge(user, clock.date),
      });
    }

    if (clock.weekday === SCHEDULE.weeklyDigestWeekday && isDue(SCHEDULE.weeklyDigestTime)) {
      due.push({
        type: NotificationType.WEEKLY_DIGEST,
        key: `weekly:${clock.date}`,
        run: () => this.sendWeeklyDigest(user, timeZone, clock),
      });
    }

    if (clock.day === 1 && isDue(SCHEDULE.monthlyReportTime)) {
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
      ...spendingReminderText(await this.userPreferencesService.getLanguageForUser(user)),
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
      ...savingsNudgeText(await this.userPreferencesService.getLanguageForUser(user)),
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

    const language = await this.userPreferencesService.getLanguageForUser(user);

    await this.notificationsService.notify(user, {
      type: NotificationType.WEEKLY_DIGEST,
      ...weeklyDigestText(language, summary, currency),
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

    const language = await this.userPreferencesService.getLanguageForUser(user);
    const name = monthName(reportMonthOf(clock).month, language);

    await this.notificationsService.notify(user, {
      type: NotificationType.MONTHLY_REPORT,
      ...monthlyReportText(language, name, summary, currency),
      route: '/transactions',
      dedupeKey: `monthly:${reportMonthKey(clock)}`,
    });
  }

  private async preferredCurrency(user: User): Promise<string> {
    const preferences = await this.userPreferencesService.findByUser(user);
    return (preferences?.preferredCurrency || 'XAF').toUpperCase();
  }
}
