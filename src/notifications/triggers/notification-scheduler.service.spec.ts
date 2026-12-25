import { DEFAULT_NOTIFICATION_SCHEDULE, NotificationType, resolveNotificationSettings } from '../notification-types';
import { NotificationSchedulerService } from './notification-scheduler.service';

describe('NotificationSchedulerService', () => {
  const douala = { id: 'u-douala', lastTimeZone: 'Africa/Douala' }; // UTC+1
  const usersRepository = { find: jest.fn() };
  const expenseQuery: any = {};
  const expensesRepository = { createQueryBuilder: jest.fn() };
  const savingsRepository = { exists: jest.fn() };
  const notificationsService = { notify: jest.fn() };
  const userPreferencesService = {
    getNotificationSettingsForUser: jest.fn(),
    getNotificationSchedulesForUsers: jest.fn(),
    findByUser: jest.fn(),
    getLanguageForUser: jest.fn(),
  };
  const periodSummaryService = { summarise: jest.fn() };
  let service: NotificationSchedulerService;

  /** Local Douala time as the matching UTC instant (Douala is UTC+1). */
  const doualaTime = (date: string, localHour: number, minute = 0) =>
    new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), localHour - 1, minute));

  beforeEach(() => {
    jest.resetAllMocks();
    ['where', 'andWhere'].forEach((name) => (expenseQuery[name] = jest.fn(() => expenseQuery)));
    expenseQuery.getExists = jest.fn().mockResolvedValue(false);
    expensesRepository.createQueryBuilder.mockReturnValue(expenseQuery);
    usersRepository.find.mockResolvedValue([douala]);
    savingsRepository.exists.mockResolvedValue(false);
    userPreferencesService.getNotificationSettingsForUser.mockResolvedValue(resolveNotificationSettings(null));
    userPreferencesService.getNotificationSchedulesForUsers.mockResolvedValue(new Map());
    userPreferencesService.findByUser.mockResolvedValue({ preferredCurrency: 'xaf' });
    userPreferencesService.getLanguageForUser.mockResolvedValue('en');
    periodSummaryService.summarise.mockResolvedValue({ spent: 0, expenseCount: 0, income: 0, topCategory: null });
    service = new NotificationSchedulerService(
      usersRepository as any,
      expensesRepository as any,
      savingsRepository as any,
      notificationsService as any,
      userPreferencesService as any,
      periodSummaryService as any,
    );
  });

  const sent = () => notificationsService.notify.mock.calls.map(([, input]) => input);

  describe('daily spending reminder (20:00 local)', () => {
    it('is sent during the 8pm hour when nothing was logged today', async () => {
      await service.runDueNotifications(doualaTime('2026-12-08', 20, 15));

      expect(sent()).toEqual([
        expect.objectContaining({
          type: NotificationType.DAILY_SPENDING_REMINDER,
          route: '/expenses/add',
          dedupeKey: 'daily-spending:2026-12-08',
        }),
      ]);
    });

    it("uses the user's own local time, not UTC", async () => {
      // 20:00 UTC is 21:00 in Douala: too late.
      await service.runDueNotifications(new Date('2026-12-08T20:00:00Z'));

      expect(sent()).toEqual([]);
    });

    it('is skipped when an expense was already logged today', async () => {
      expenseQuery.getExists.mockResolvedValue(true);

      await service.runDueNotifications(doualaTime('2026-12-08', 20));

      expect(sent()).toEqual([]);
    });

    it('is skipped when the user switched it off', async () => {
      userPreferencesService.getNotificationSettingsForUser.mockResolvedValue({
        ...resolveNotificationSettings(null),
        [NotificationType.DAILY_SPENDING_REMINDER]: false,
      });

      await service.runDueNotifications(doualaTime('2026-12-08', 20));

      expect(sent()).toEqual([]);
      expect(expenseQuery.getExists).not.toHaveBeenCalled();
    });

    it('does not repeat the work on the later checks within the same hour', async () => {
      await service.runDueNotifications(doualaTime('2026-12-08', 20, 0));
      await service.runDueNotifications(doualaTime('2026-12-08', 20, 15));
      await service.runDueNotifications(doualaTime('2026-12-08', 20, 30));

      expect(notificationsService.notify).toHaveBeenCalledTimes(1);
      expect(expenseQuery.getExists).toHaveBeenCalledTimes(1);
    });

    it('is not sent at other hours', async () => {
      await service.runDueNotifications(doualaTime('2026-12-08', 17));
      await service.runDueNotifications(doualaTime('2026-12-08', 21));

      expect(sent()).toEqual([]);
      expect(userPreferencesService.getNotificationSettingsForUser).not.toHaveBeenCalled();
    });
  });

  describe('daily savings nudge (19:00 local)', () => {
    it('is sent when nothing was saved today', async () => {
      await service.runDueNotifications(doualaTime('2026-12-08', 19));

      expect(sent()).toEqual([
        expect.objectContaining({
          type: NotificationType.DAILY_SAVINGS_NUDGE,
          route: '/savings/add',
          dedupeKey: 'daily-savings:2026-12-08',
        }),
      ]);
      expect(savingsRepository.exists).toHaveBeenCalledWith({ where: { userId: 'u-douala', date: '2026-12-08' } });
    });

    it('is skipped when the user already saved today', async () => {
      savingsRepository.exists.mockResolvedValue(true);

      await service.runDueNotifications(doualaTime('2026-12-08', 19));

      expect(sent()).toEqual([]);
    });
  });

  describe('weekly digest (Saturday 18:00 local)', () => {
    it('summarises the last seven local days in the preferred currency', async () => {
      periodSummaryService.summarise.mockResolvedValue({ spent: 45500, expenseCount: 6, income: 100000, topCategory: 'Food' });

      await service.runDueNotifications(doualaTime('2026-12-05', 18)); // Saturday

      expect(periodSummaryService.summarise).toHaveBeenCalledWith(
        douala,
        new Date('2026-11-28T23:00:00.000Z'), // start of Sun 29 Nov, Douala time (six days back from Sat 5 Dec)
        new Date('2026-12-05T23:00:00.000Z'), // start of Sun 6 Dec
        'XAF',
      );
      expect(sent()).toEqual([
        expect.objectContaining({
          type: NotificationType.WEEKLY_DIGEST,
          title: 'Your week in money',
          body: 'You spent 45,500 XAF across 6 expenses, mostly on Food and earned 100,000 XAF this week.',
          dedupeKey: 'weekly:2026-12-05',
        }),
      ]);
    });

    it('is not sent on other days', async () => {
      await service.runDueNotifications(doualaTime('2026-12-04', 18)); // Friday

      expect(periodSummaryService.summarise).not.toHaveBeenCalled();
    });

    it('is skipped for a week with no activity', async () => {
      await service.runDueNotifications(doualaTime('2026-12-05', 18));

      expect(sent()).toEqual([]);
    });
  });

  describe('monthly report (1st at 09:00 local)', () => {
    it('reports on the month that just ended', async () => {
      periodSummaryService.summarise.mockResolvedValue({ spent: 180000, expenseCount: 30, income: 250000, topCategory: 'Bills' });

      await service.runDueNotifications(doualaTime('2026-12-01', 9));

      expect(periodSummaryService.summarise).toHaveBeenCalledWith(
        douala,
        new Date('2026-10-31T23:00:00.000Z'), // start of 1 Nov, Douala time
        new Date('2026-11-30T23:00:00.000Z'), // start of 1 Dec
        'XAF',
      );
      expect(sent()).toEqual([
        expect.objectContaining({
          type: NotificationType.MONTHLY_REPORT,
          title: 'Your November report',
          body: 'In November, you earned 250,000 XAF and spent 180,000 XAF, mostly on Bills.',
          dedupeKey: 'monthly:2026-11',
        }),
      ]);
    });

    it('reports on December when it runs on 1 January', async () => {
      periodSummaryService.summarise.mockResolvedValue({ spent: 1000, expenseCount: 1, income: 0, topCategory: 'Food' });

      await service.runDueNotifications(doualaTime('2027-01-01', 9));

      expect(sent()).toEqual([
        expect.objectContaining({
          title: 'Your December report',
          body: 'In December, you spent 1,000 XAF, mostly on Food.',
          dedupeKey: 'monthly:2026-12',
        }),
      ]);
    });

    it('is not sent on other days of the month', async () => {
      await service.runDueNotifications(doualaTime('2026-12-02', 9));

      expect(periodSummaryService.summarise).not.toHaveBeenCalled();
    });
  });

  describe("the user's own times and quiet hours", () => {
    const withSchedule = (schedule: Partial<typeof DEFAULT_NOTIFICATION_SCHEDULE>) =>
      userPreferencesService.getNotificationSchedulesForUsers.mockResolvedValue(
        new Map([['u-douala', { ...DEFAULT_NOTIFICATION_SCHEDULE, ...schedule }]]),
      );

    it('reads the times for the whole batch of users at once', async () => {
      await service.runDueNotifications(doualaTime('2026-12-08', 12));

      expect(userPreferencesService.getNotificationSchedulesForUsers).toHaveBeenCalledWith(['u-douala']);
    });

    it('sends the spending reminder at the chosen time, within the following hour', async () => {
      withSchedule({ dailySpendingTime: '18:30' });

      await service.runDueNotifications(doualaTime('2026-12-08', 18, 15));
      expect(sent()).toEqual([]);

      await service.runDueNotifications(doualaTime('2026-12-08', 18, 30));
      expect(sent()).toEqual([expect.objectContaining({ dedupeKey: 'daily-spending:2026-12-08' })]);
    });

    it('no longer sends at the old fixed hour once another time is chosen', async () => {
      withSchedule({ dailySpendingTime: '07:30', dailySavingsTime: '08:00' });

      await service.runDueNotifications(doualaTime('2026-12-08', 20));
      await service.runDueNotifications(doualaTime('2026-12-08', 19));

      expect(sent()).toEqual([]);
    });

    it('stops looking an hour after the chosen time', async () => {
      withSchedule({ dailySavingsTime: '12:00' });

      await service.runDueNotifications(doualaTime('2026-12-08', 13, 0));

      expect(sent()).toEqual([]);
    });

    it('sends nothing during quiet hours', async () => {
      withSchedule({ quietHoursStart: '18:00', quietHoursEnd: '23:00' });

      await service.runDueNotifications(doualaTime('2026-12-08', 20));
      await service.runDueNotifications(doualaTime('2026-12-08', 19));
      await service.runDueNotifications(doualaTime('2026-12-05', 18)); // Saturday digest

      expect(sent()).toEqual([]);
      expect(userPreferencesService.getNotificationSettingsForUser).not.toHaveBeenCalled();
    });

    it('moves a reminder that falls in quiet hours to when they end, as the app does', async () => {
      withSchedule({ dailySpendingTime: '23:00', quietHoursStart: '22:00', quietHoursEnd: '07:00' });

      await service.runDueNotifications(doualaTime('2026-12-08', 23));
      expect(sent()).toEqual([]);

      await service.runDueNotifications(doualaTime('2026-12-08', 7, 0));
      expect(sent()).toEqual([expect.objectContaining({ type: NotificationType.DAILY_SPENDING_REMINDER })]);
    });

    it('sends at the usual times when quiet hours are off', async () => {
      withSchedule({ quietHoursEnabled: false, quietHoursStart: '18:00', quietHoursEnd: '23:00' });

      await service.runDueNotifications(doualaTime('2026-12-08', 20));

      expect(sent()).toEqual([expect.objectContaining({ type: NotificationType.DAILY_SPENDING_REMINDER })]);
    });

    it('uses the default times when the times cannot be read', async () => {
      userPreferencesService.getNotificationSchedulesForUsers.mockRejectedValue(new Error('db down'));

      await service.runDueNotifications(doualaTime('2026-12-08', 20));

      expect(sent()).toEqual([expect.objectContaining({ type: NotificationType.DAILY_SPENDING_REMINDER })]);
    });
  });

  it('treats a user with no saved time zone as UTC', async () => {
    usersRepository.find.mockResolvedValue([{ id: 'u-none', lastTimeZone: null }]);

    await service.runDueNotifications(new Date('2026-12-08T20:00:00Z'));

    expect(sent()).toEqual([expect.objectContaining({ dedupeKey: 'daily-spending:2026-12-08' })]);
  });

  it("keeps going when one user's notifications fail", async () => {
    usersRepository.find.mockResolvedValue([{ id: 'broken', lastTimeZone: 'UTC' }, { id: 'fine', lastTimeZone: 'UTC' }]);
    userPreferencesService.getNotificationSettingsForUser.mockRejectedValueOnce(new Error('boom'));

    await service.runDueNotifications(new Date('2026-12-08T20:00:00Z'));

    expect(notificationsService.notify).toHaveBeenCalledTimes(1);
    expect(notificationsService.notify).toHaveBeenCalledWith({ id: 'fine', lastTimeZone: 'UTC' }, expect.anything());
  });

  it('reads every batch of users', async () => {
    const batch = Array.from({ length: 500 }, (_, index) => ({ id: `u${index}`, lastTimeZone: 'UTC' }));
    usersRepository.find.mockResolvedValueOnce(batch).mockResolvedValueOnce([{ id: 'last', lastTimeZone: 'UTC' }]);

    await service.runDueNotifications(new Date('2026-12-08T12:00:00Z'));

    expect(usersRepository.find).toHaveBeenCalledTimes(2);
    expect(usersRepository.find).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 500, take: 500 }));
  });
});
