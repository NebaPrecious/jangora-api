import { NOTIFICATION_TYPES, NotificationType, resolveNotificationSettings } from './notification-types';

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
