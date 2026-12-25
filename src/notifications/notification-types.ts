/** The eight notification types from the requirements doc (section 2.6). Each has its own on/off switch. */
export enum NotificationType {
  DAILY_SPENDING_REMINDER = 'daily_spending_reminder',
  DAILY_SAVINGS_NUDGE = 'daily_savings_nudge',
  BUDGET_WARNING = 'budget_warning',
  BUDGET_EXCEEDED = 'budget_exceeded',
  WEEKLY_DIGEST = 'weekly_digest',
  MONTHLY_REPORT = 'monthly_report',
  SAVINGS_STREAK = 'savings_streak',
  GOAL_ACHIEVED = 'goal_achieved',
}

export const NOTIFICATION_TYPES = Object.values(NotificationType);

export type NotificationSettings = Record<NotificationType, boolean>;

/** What the saved preference columns say, used until the user saves per-type switches. */
export interface LegacyNotificationFlags {
  dailyExpenseReminder?: boolean | null;
  dailySavingsReminder?: boolean | null;
  budgetAlertsEnabled?: boolean | null;
  notificationSettings?: Partial<Record<string, unknown>> | null;
}

/**
 * The switches in effect for a user.
 *
 * Switches the user saved win. Otherwise they follow the three old onboarding choices, as the app
 * already read them: Smart Reminders -> dailyExpenseReminder, Savings Goal Alerts -> dailySavingsReminder,
 * Weekly Financial Summary -> budgetAlertsEnabled. A user with no saved preferences gets everything on.
 */
export function resolveNotificationSettings(preferences?: LegacyNotificationFlags | null): NotificationSettings {
  const spending = preferences?.dailyExpenseReminder ?? true;
  const savings = preferences?.dailySavingsReminder ?? true;
  const summary = preferences?.budgetAlertsEnabled ?? true;

  const fromOldChoices: NotificationSettings = {
    [NotificationType.DAILY_SPENDING_REMINDER]: spending,
    [NotificationType.DAILY_SAVINGS_NUDGE]: savings,
    [NotificationType.SAVINGS_STREAK]: savings,
    [NotificationType.GOAL_ACHIEVED]: savings,
    [NotificationType.BUDGET_WARNING]: summary,
    [NotificationType.BUDGET_EXCEEDED]: summary,
    [NotificationType.WEEKLY_DIGEST]: summary,
    [NotificationType.MONTHLY_REPORT]: summary,
  };

  const saved = preferences?.notificationSettings ?? {};

  return NOTIFICATION_TYPES.reduce((settings, type) => {
    const value = saved[type];
    settings[type] = typeof value === 'boolean' ? value : fromOldChoices[type];
    return settings;
  }, {} as NotificationSettings);
}

/** When the time-based notifications go out, in the user's local time ("HH:mm", 24h clock). */
export interface NotificationSchedule {
  dailySpendingTime: string;
  dailySavingsTime: string;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
}

/** Matches the times the reminders always used (20:00 and 19:00) and the app's default quiet hours. */
export const DEFAULT_NOTIFICATION_SCHEDULE: NotificationSchedule = {
  dailySpendingTime: '20:00',
  dailySavingsTime: '19:00',
  quietHoursEnabled: true,
  quietHoursStart: '22:00',
  quietHoursEnd: '07:00',
};

export const TIME_OF_DAY_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface NotificationScheduleColumns {
  dailySpendingTime?: string | null;
  dailySavingsTime?: string | null;
  quietHoursEnabled?: boolean | null;
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
}

/** The schedule in effect: saved values when they are valid times, defaults otherwise. */
export function resolveNotificationSchedule(preferences?: NotificationScheduleColumns | null): NotificationSchedule {
  const time = (value: string | null | undefined, fallback: string) =>
    typeof value === 'string' && TIME_OF_DAY_PATTERN.test(value) ? value : fallback;

  return {
    dailySpendingTime: time(preferences?.dailySpendingTime, DEFAULT_NOTIFICATION_SCHEDULE.dailySpendingTime),
    dailySavingsTime: time(preferences?.dailySavingsTime, DEFAULT_NOTIFICATION_SCHEDULE.dailySavingsTime),
    quietHoursEnabled:
      typeof preferences?.quietHoursEnabled === 'boolean'
        ? preferences.quietHoursEnabled
        : DEFAULT_NOTIFICATION_SCHEDULE.quietHoursEnabled,
    quietHoursStart: time(preferences?.quietHoursStart, DEFAULT_NOTIFICATION_SCHEDULE.quietHoursStart),
    quietHoursEnd: time(preferences?.quietHoursEnd, DEFAULT_NOTIFICATION_SCHEDULE.quietHoursEnd),
  };
}

/** "HH:mm" to minutes after midnight. */
export function minutesOfDay(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

/** True when `minutes` (after midnight) falls inside the quiet window, which may cross midnight. Same rule as the app. */
export function isWithinQuietHours(minutes: number, schedule: NotificationSchedule): boolean {
  if (!schedule.quietHoursEnabled) return false;

  const start = minutesOfDay(schedule.quietHoursStart);
  const end = minutesOfDay(schedule.quietHoursEnd);
  return start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

/** The app names the types in kebab-case ("daily-spending"); the server stores snake_case. */
export const NOTIFICATION_KIND_TO_TYPE = {
  'daily-spending': NotificationType.DAILY_SPENDING_REMINDER,
  'daily-savings': NotificationType.DAILY_SAVINGS_NUDGE,
  'budget-warning': NotificationType.BUDGET_WARNING,
  'budget-exceeded': NotificationType.BUDGET_EXCEEDED,
  'weekly-digest': NotificationType.WEEKLY_DIGEST,
  'monthly-report': NotificationType.MONTHLY_REPORT,
  'savings-streak': NotificationType.SAVINGS_STREAK,
  'goal-achieved': NotificationType.GOAL_ACHIEVED,
} as const satisfies Record<string, NotificationType>;

export type NotificationKind = keyof typeof NOTIFICATION_KIND_TO_TYPE;

export const NOTIFICATION_KINDS = Object.keys(NOTIFICATION_KIND_TO_TYPE) as NotificationKind[];

/** The settings screen's shape (GET/PUT /notifications/settings). */
export interface AppNotificationSettings extends NotificationSchedule {
  enabled: Record<NotificationKind, boolean>;
}

export function toAppNotificationSettings(
  settings: NotificationSettings,
  schedule: NotificationSchedule,
): AppNotificationSettings {
  const enabled = NOTIFICATION_KINDS.reduce(
    (result, kind) => {
      result[kind] = settings[NOTIFICATION_KIND_TO_TYPE[kind]];
      return result;
    },
    {} as Record<NotificationKind, boolean>,
  );

  return { enabled, ...schedule };
}
