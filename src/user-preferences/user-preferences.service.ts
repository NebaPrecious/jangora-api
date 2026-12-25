import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Language, resolveLanguage } from '../common/language';
import { User } from '../users/entities/user.entity';
import {
  NotificationSchedule,
  NotificationSettings,
  NotificationType,
  resolveNotificationSchedule,
  resolveNotificationSettings,
} from '../notifications/notification-types';
import { UpdateUserPreferencesDto } from './dto/update-user-preferences.dto';
import { UserPreference } from './entities/user-preference.entity';

export interface DefaultUserPreferences {
  id: null;
  user: User;
  primaryGoals: string[];
  preferredCurrency: string;
  incomeRange: string | null;
  notificationPreferences: string[];
  language: string;
  onboardingCompleted: boolean;
}

/** Removes leading emoji/symbols from a label, e.g. "💰 Save More" -> "Save More". */
export function cleanPreferenceLabel(label: string): string {
  return label.replace(/^[^\p{L}\p{N}]+/u, '').trim();
}

const cleanLabels = (labels: string[]): string[] => labels.map(cleanPreferenceLabel).filter(Boolean);

@Injectable()
export class UserPreferencesService implements OnModuleInit {
  private readonly logger = new Logger(UserPreferencesService.name);

  constructor(
    @InjectRepository(UserPreference)
    private readonly preferencesRepository: Repository<UserPreference>,
  ) {}

  /**
   * Goal labels used to be saved with an emoji in front ("💰 Save More").
   * Strip them from already-saved rows once at startup; does nothing when no row needs it.
   */
  async onModuleInit(): Promise<void> {
    try {
      const result = await this.preferencesRepository.query(`
        UPDATE user_preferences
        SET "primaryGoals" = ARRAY(
              SELECT btrim(regexp_replace(goal, '^[^[:alnum:]]+', ''))
              FROM unnest("primaryGoals") AS goal
            ),
            "primaryGoal" = btrim(regexp_replace("primaryGoal", '^[^[:alnum:]]+', ''))
        WHERE EXISTS (SELECT 1 FROM unnest("primaryGoals") AS goal WHERE goal ~ '^[^[:alnum:]]')
           OR "primaryGoal" ~ '^[^[:alnum:]]'
      `);
      const updated = Array.isArray(result) ? Number(result[1] ?? 0) : 0;

      if (updated > 0) {
        this.logger.log(`Removed emoji from saved goal labels for ${updated} user(s).`);
      }
    } catch (error) {
      this.logger.warn(`Could not clean saved goal labels: ${(error as Error).message}`);
    }
  }

  async findByUser(user: User): Promise<UserPreference | null> {
    return this.preferencesRepository.findOne({
      where: { user: { id: user.id } },
      relations: { user: true },
    });
  }

  async getForUser(user: User): Promise<UserPreference | DefaultUserPreferences> {
    const preferences = await this.findByUser(user);
    return preferences ?? this.buildDefaultPreferences(user);
  }

  async upsertForUser(user: User, input: UpdateUserPreferencesDto): Promise<UserPreference> {
    const existing = await this.findByUser(user);
    const preferences = existing ?? this.preferencesRepository.create({ user });

    if (input.primaryGoals !== undefined) {
      preferences.primaryGoals = cleanLabels(input.primaryGoals);
      preferences.primaryGoal = preferences.primaryGoals[0] ?? null;
    }

    if (input.preferredCurrency !== undefined) {
      preferences.preferredCurrency = input.preferredCurrency;
    }

    if (input.language !== undefined) {
      preferences.language = input.language;
    }

    if (input.incomeRange !== undefined) {
      preferences.incomeRange = input.incomeRange;
    }

    if (input.notificationPreferences !== undefined) {
      const notificationLabels = cleanLabels(input.notificationPreferences);
      preferences.notificationPreferences = notificationLabels;
      preferences.notificationsEnabled = notificationLabels.length > 0;
      preferences.dailyExpenseReminder = notificationLabels.includes('Smart Reminders');
      preferences.dailySavingsReminder = notificationLabels.includes('Savings Goal Alerts');
      preferences.budgetAlertsEnabled = notificationLabels.includes('Weekly Financial Summary');
    }

    if (input.notificationSettings !== undefined) {
      this.applyNotificationSwitches(preferences, input.notificationSettings);
    }

    if (input.onboardingCompleted !== undefined) {
      preferences.onboardingCompleted = input.onboardingCompleted;
    }

    return this.preferencesRepository.save(preferences);
  }

  /** The language the user reads the app in, for texts the server writes (notifications, AI, budget tips). */
  async getLanguageForUser(user: User): Promise<Language> {
    return resolveLanguage((await this.findByUser(user))?.language);
  }

  /** The notification switches in effect for this user. */
  async getNotificationSettingsForUser(user: User) {
    return resolveNotificationSettings(await this.findByUser(user));
  }

  /** When the user's time-based notifications go out (reminder times and quiet hours). */
  async getNotificationScheduleForUser(user: User): Promise<NotificationSchedule> {
    return resolveNotificationSchedule(await this.findByUser(user));
  }

  /** Schedules for many users at once (the notification scheduler reads a batch of users per query). */
  async getNotificationSchedulesForUsers(userIds: string[]): Promise<Map<string, NotificationSchedule>> {
    const schedules = new Map<string, NotificationSchedule>();

    if (!userIds.length) {
      return schedules;
    }

    const rows = await this.preferencesRepository.find({
      where: { user: { id: In(userIds) } },
      relations: { user: true },
      select: {
        id: true,
        user: { id: true },
        dailySpendingTime: true,
        dailySavingsTime: true,
        quietHoursEnabled: true,
        quietHoursStart: true,
        quietHoursEnd: true,
      },
    });

    for (const row of rows) {
      if (row.user?.id) {
        schedules.set(row.user.id, resolveNotificationSchedule(row));
      }
    }

    return schedules;
  }

  /** Saves the notification settings screen: per-type switches, reminder times and quiet hours. */
  async updateNotificationPreferencesForUser(
    user: User,
    input: { switches?: Partial<NotificationSettings>; schedule?: Partial<NotificationSchedule> },
  ): Promise<{ settings: NotificationSettings; schedule: NotificationSchedule }> {
    const preferences = (await this.findByUser(user)) ?? this.preferencesRepository.create({ user });

    if (input.switches !== undefined) {
      this.applyNotificationSwitches(preferences, input.switches);
    }

    const schedule = input.schedule ?? {};
    if (schedule.dailySpendingTime !== undefined) preferences.dailySpendingTime = schedule.dailySpendingTime;
    if (schedule.dailySavingsTime !== undefined) preferences.dailySavingsTime = schedule.dailySavingsTime;
    if (schedule.quietHoursEnabled !== undefined) preferences.quietHoursEnabled = schedule.quietHoursEnabled;
    if (schedule.quietHoursStart !== undefined) preferences.quietHoursStart = schedule.quietHoursStart;
    if (schedule.quietHoursEnd !== undefined) preferences.quietHoursEnd = schedule.quietHoursEnd;

    const saved = await this.preferencesRepository.save(preferences);

    return { settings: resolveNotificationSettings(saved), schedule: resolveNotificationSchedule(saved) };
  }

  /** Stores per-type switches and keeps the older on/off columns in step with them. */
  private applyNotificationSwitches(preferences: UserPreference, switches: Partial<NotificationSettings>): void {
    const settings = { ...resolveNotificationSettings(preferences), ...switches };
    preferences.notificationSettings = settings;
    preferences.notificationsEnabled = Object.values(settings).some(Boolean);
    preferences.dailyExpenseReminder = settings[NotificationType.DAILY_SPENDING_REMINDER];
    preferences.dailySavingsReminder = settings[NotificationType.DAILY_SAVINGS_NUDGE];
    preferences.budgetAlertsEnabled =
      settings[NotificationType.BUDGET_WARNING] || settings[NotificationType.BUDGET_EXCEEDED];
  }

  private buildDefaultPreferences(user: User): DefaultUserPreferences {
    return {
      id: null,
      user,
      primaryGoals: [],
      preferredCurrency: 'XAF',
      incomeRange: null,
      notificationPreferences: [],
      language: 'en',
      onboardingCompleted: false,
    };
  }
}
