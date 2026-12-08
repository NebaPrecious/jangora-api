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
