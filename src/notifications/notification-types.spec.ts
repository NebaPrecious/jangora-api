import {
  DEFAULT_NOTIFICATION_SCHEDULE,
  isWithinQuietHours,
  minutesOfDay,
  NOTIFICATION_KINDS,
  NOTIFICATION_TYPES,
  NotificationType,
  resolveNotificationSchedule,
  resolveNotificationSettings,
  toAppNotificationSettings,
} from './notification-types';

describe('resolveNotificationSettings', () => {
  it('has every type on for a user with no saved preferences', () => {
    const settings = resolveNotificationSettings(null);

    expect(Object.keys(settings).sort()).toEqual([...NOTIFICATION_TYPES].sort());
    expect(Object.values(settings).every(Boolean)).toBe(true);
  });

  it('maps the three old onboarding choices onto the new types', () => {
    const settings = resolveNotificationSettings({
      dailyExpenseReminder: false, // Smart Reminders not chosen
      dailySavingsReminder: true, // Savings Goal Alerts chosen
      budgetAlertsEnabled: false, // Weekly Financial Summary not chosen
    });

    expect(settings[NotificationType.DAILY_SPENDING_REMINDER]).toBe(false);
    expect(settings[NotificationType.DAILY_SAVINGS_NUDGE]).toBe(true);
    expect(settings[NotificationType.SAVINGS_STREAK]).toBe(true);
    expect(settings[NotificationType.GOAL_ACHIEVED]).toBe(true);
    expect(settings[NotificationType.BUDGET_WARNING]).toBe(false);
    expect(settings[NotificationType.BUDGET_EXCEEDED]).toBe(false);
    expect(settings[NotificationType.WEEKLY_DIGEST]).toBe(false);
    expect(settings[NotificationType.MONTHLY_REPORT]).toBe(false);
  });

  it('lets switches the user saved win over the old choices, and ignores junk', () => {
    const settings = resolveNotificationSettings({
      budgetAlertsEnabled: false,
      notificationSettings: { weekly_digest: true, goal_achieved: 'no', unknown_type: true },
    });

    expect(settings[NotificationType.WEEKLY_DIGEST]).toBe(true);
    expect(settings[NotificationType.MONTHLY_REPORT]).toBe(false);
    expect(settings[NotificationType.GOAL_ACHIEVED]).toBe(true);
    expect(settings).not.toHaveProperty('unknown_type');
  });
});

describe('notification schedule', () => {
  it('falls back to the default times for missing or malformed values', () => {
    expect(resolveNotificationSchedule(null)).toEqual(DEFAULT_NOTIFICATION_SCHEDULE);
    expect(
      resolveNotificationSchedule({ dailySpendingTime: '21:15', dailySavingsTime: 'later', quietHoursEnabled: false, quietHoursStart: null }),
    ).toEqual({ ...DEFAULT_NOTIFICATION_SCHEDULE, dailySpendingTime: '21:15', quietHoursEnabled: false });
  });

  it('applies quiet hours across midnight, like the app', () => {
    const schedule = DEFAULT_NOTIFICATION_SCHEDULE; // 22:00-07:00
    expect(isWithinQuietHours(minutesOfDay('23:30'), schedule)).toBe(true);
    expect(isWithinQuietHours(minutesOfDay('06:59'), schedule)).toBe(true);
    expect(isWithinQuietHours(minutesOfDay('07:00'), schedule)).toBe(false);
    expect(isWithinQuietHours(minutesOfDay('21:59'), schedule)).toBe(false);
    expect(isWithinQuietHours(minutesOfDay('13:00'), { ...schedule, quietHoursStart: '12:00', quietHoursEnd: '14:00' })).toBe(true);
    expect(isWithinQuietHours(minutesOfDay('23:30'), { ...schedule, quietHoursEnabled: false })).toBe(false);
  });

  it("converts the stored switches to the app's kebab-case names", () => {
    const settings = { ...resolveNotificationSettings(null), [NotificationType.SAVINGS_STREAK]: false };
    const app = toAppNotificationSettings(settings, DEFAULT_NOTIFICATION_SCHEDULE);

    expect(Object.keys(app.enabled)).toEqual(NOTIFICATION_KINDS);
    expect(app.enabled['savings-streak']).toBe(false);
    expect(app.enabled['daily-spending']).toBe(true);
    expect(app.quietHoursEnd).toBe('07:00');
  });
});
