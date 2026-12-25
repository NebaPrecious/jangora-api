import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UserPreference } from './entities/user-preference.entity';
import { UserPreferencesService } from './user-preferences.service';

describe('UserPreferencesService', () => {
  let service: UserPreferencesService;
  const user = { id: 'user-id' } as any;
  const preferencesRepository = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
  };

  beforeEach(async () => {
    preferencesRepository.findOne.mockReset();
    preferencesRepository.create.mockReset();
    preferencesRepository.save.mockReset();
    preferencesRepository.find.mockReset();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserPreferencesService,
        {
          provide: getRepositoryToken(UserPreference),
          useValue: preferencesRepository,
        },
      ],
    }).compile();

    service = module.get<UserPreferencesService>(UserPreferencesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should return default preferences when none exist', async () => {
    preferencesRepository.findOne.mockResolvedValue(null);

    await expect(service.getForUser(user)).resolves.toMatchObject({
      user,
      primaryGoals: [],
      preferredCurrency: 'XAF',
      incomeRange: null,
      notificationPreferences: [],
      onboardingCompleted: false,
    });
  });

  it('should create preferences when none exist', async () => {
    const created = { user };
    const saved = { id: 'pref-id', user, primaryGoals: ['Save More'] };
    preferencesRepository.findOne.mockResolvedValue(null);
    preferencesRepository.create.mockReturnValue(created);
    preferencesRepository.save.mockResolvedValue(saved);

    await expect(
      service.upsertForUser(user, {
        primaryGoals: ['Save More'],
        preferredCurrency: 'USD',
        notificationPreferences: ['Smart Reminders'],
        onboardingCompleted: true,
      }),
    ).resolves.toEqual(saved);
    expect(preferencesRepository.create).toHaveBeenCalledWith({ user });
    expect(preferencesRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        user,
        primaryGoals: ['Save More'],
        preferredCurrency: 'USD',
        notificationsEnabled: true,
      }),
    );
  });

  it('should update the same preferences record on repeat calls', async () => {
    const existing = { id: 'pref-id', user, primaryGoals: [] };
    preferencesRepository.findOne.mockResolvedValue(existing);
    preferencesRepository.save.mockImplementation(async (value) => value);

    const result = await service.upsertForUser(user, {
      primaryGoals: ['Budget Better'],
      preferredCurrency: 'XAF',
    });

    expect(result).toBe(existing);
    expect(preferencesRepository.create).not.toHaveBeenCalled();
    expect(preferencesRepository.save).toHaveBeenCalledWith(existing);
  });

  it('should save notification switches over the ones already in effect and keep the old flags in step', async () => {
    const existing: any = { dailyExpenseReminder: true, dailySavingsReminder: true, budgetAlertsEnabled: true, notificationSettings: null };
    preferencesRepository.findOne.mockResolvedValue(existing);
    preferencesRepository.save.mockImplementation(async (value: any) => value);

    const saved = await service.upsertForUser(user, {
      notificationSettings: { daily_spending_reminder: false, budget_warning: false, budget_exceeded: false },
    });

    expect(saved.notificationSettings).toEqual(
      expect.objectContaining({ daily_spending_reminder: false, budget_warning: false, weekly_digest: true }),
    );
    expect(saved.dailyExpenseReminder).toBe(false);
    expect(saved.dailySavingsReminder).toBe(true);
    expect(saved.budgetAlertsEnabled).toBe(false);
    expect(saved.notificationsEnabled).toBe(true);
  });

  it('should report the switches in effect for a user', async () => {
    preferencesRepository.findOne.mockResolvedValue({ notificationSettings: { weekly_digest: false } });

    await expect(service.getNotificationSettingsForUser(user)).resolves.toEqual(
      expect.objectContaining({ weekly_digest: false, goal_achieved: true }),
    );
  });

  describe('notification settings screen', () => {
    it('saves switches (keeping the older columns in step), reminder times and quiet hours', async () => {
      preferencesRepository.findOne.mockResolvedValue(null);
      preferencesRepository.create.mockImplementation((value) => ({ ...value }));
      preferencesRepository.save.mockImplementation(async (value) => value);

      const result = await service.updateNotificationPreferencesForUser(user, {
        switches: { daily_spending_reminder: false, budget_warning: false, budget_exceeded: false },
        schedule: { dailySavingsTime: '06:45', quietHoursEnabled: false, quietHoursStart: '23:00' },
      });

      expect(preferencesRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          user,
          dailyExpenseReminder: false,
          budgetAlertsEnabled: false,
          dailySavingsTime: '06:45',
          quietHoursEnabled: false,
          quietHoursStart: '23:00',
          notificationSettings: expect.objectContaining({ daily_spending_reminder: false, goal_achieved: true }),
        }),
      );
      expect(result.settings).toEqual(expect.objectContaining({ daily_spending_reminder: false, weekly_digest: true }));
      expect(result.schedule).toEqual({
        dailySpendingTime: '20:00',
        dailySavingsTime: '06:45',
        quietHoursEnabled: false,
        quietHoursStart: '23:00',
        quietHoursEnd: '07:00',
      });
    });

    it('returns the defaults when nothing was saved', async () => {
      preferencesRepository.findOne.mockResolvedValue(null);

      await expect(service.getNotificationScheduleForUser(user)).resolves.toEqual({
        dailySpendingTime: '20:00',
        dailySavingsTime: '19:00',
        quietHoursEnabled: true,
        quietHoursStart: '22:00',
        quietHoursEnd: '07:00',
      });
    });

    it('reads the schedules of a batch of users in one query', async () => {
      preferencesRepository.find.mockResolvedValue([
        { user: { id: 'a' }, dailySpendingTime: '21:00', dailySavingsTime: '19:00', quietHoursEnabled: true, quietHoursStart: null, quietHoursEnd: null },
      ]);

      const schedules = await service.getNotificationSchedulesForUsers(['a', 'b']);

      expect(preferencesRepository.find).toHaveBeenCalledTimes(1);
      expect(schedules.get('a')).toEqual(expect.objectContaining({ dailySpendingTime: '21:00', quietHoursStart: '22:00' }));
      expect(schedules.has('b')).toBe(false);
      await expect(service.getNotificationSchedulesForUsers([])).resolves.toEqual(new Map());
      expect(preferencesRepository.find).toHaveBeenCalledTimes(1);
    });
  });
});
