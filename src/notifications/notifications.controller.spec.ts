import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { UsersService } from '../users/users.service';
import { DEFAULT_NOTIFICATION_SCHEDULE, NotificationType, resolveNotificationSettings } from './notification-types';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(),
}));

describe('NotificationsController', () => {
  const user = { id: 'user-id' };
  const request = { user: { uid: 'firebase-uid' } } as any;
  const id = '11111111-1111-4111-8111-111111111111';
  const service = {
    findForUser: jest.fn(),
    countUnread: jest.fn(),
    markReadForUser: jest.fn(),
    markAllReadForUser: jest.fn(),
  };
  const usersService = { findByFirebaseUid: jest.fn() };
  const userPreferencesService = {
    getNotificationSettingsForUser: jest.fn(),
    getNotificationScheduleForUser: jest.fn(),
    updateNotificationPreferencesForUser: jest.fn(),
  };
  let controller: NotificationsController;

  beforeEach(async () => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);

    const module = await Test.createTestingModule({
      controllers: [NotificationsController],
      providers: [
        { provide: NotificationsService, useValue: service },
        { provide: UsersService, useValue: usersService },
        { provide: UserPreferencesService, useValue: userPreferencesService },
      ],
    })
      .overrideGuard(FirebaseAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get(NotificationsController);
  });

  it('lists with sensible paging defaults', async () => {
    service.findForUser.mockResolvedValue({ data: [], meta: {} });

    await controller.list(request);

    expect(service.findForUser).toHaveBeenCalledWith(user, 1, 30);
  });

  it('caps the page size and rejects nonsense paging', async () => {
    service.findForUser.mockResolvedValue({ data: [], meta: {} });

    await controller.list(request, '2', '500');
    expect(service.findForUser).toHaveBeenCalledWith(user, 2, 100);

    await expect(controller.list(request, '0')).rejects.toThrow('valid pagination');
  });

  it('returns the unread count', async () => {
    service.countUnread.mockResolvedValue(5);

    await expect(controller.unreadCount(request)).resolves.toEqual({ unreadCount: 5 });
  });

  it('marks one as read, and treats a malformed id as not found', async () => {
    service.markReadForUser.mockResolvedValue({ id });

    await expect(controller.markRead(request, id)).resolves.toEqual({ id });
    expect(service.markReadForUser).toHaveBeenCalledWith(user, id);
    await expect(controller.markRead(request, 'nope')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('marks all as read', async () => {
    service.markAllReadForUser.mockResolvedValue({ updated: 2 });

    await expect(controller.markAllRead(request)).resolves.toEqual({ updated: 2 });
  });

  it('404s when the user has not been synchronized', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(null);

    await expect(controller.unreadCount(request)).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('settings', () => {
    const appDefaults = {
      enabled: {
        'daily-spending': true,
        'daily-savings': true,
        'budget-warning': true,
        'budget-exceeded': true,
        'weekly-digest': true,
        'monthly-report': true,
        'savings-streak': true,
        'goal-achieved': true,
      },
      dailySpendingTime: '20:00',
      dailySavingsTime: '19:00',
      quietHoursEnabled: true,
      quietHoursStart: '22:00',
      quietHoursEnd: '07:00',
    };

    it("returns the app's settings shape, matching the app's defaults for a new user", async () => {
      userPreferencesService.getNotificationSettingsForUser.mockResolvedValue(resolveNotificationSettings(null));
      userPreferencesService.getNotificationScheduleForUser.mockResolvedValue(DEFAULT_NOTIFICATION_SCHEDULE);

      await expect(controller.getSettings(request)).resolves.toEqual(appDefaults);
    });

    it('maps kebab-case switches to the stored types and saves times and quiet hours', async () => {
      userPreferencesService.updateNotificationPreferencesForUser.mockResolvedValue({
        settings: { ...resolveNotificationSettings(null), [NotificationType.WEEKLY_DIGEST]: false },
        schedule: { ...DEFAULT_NOTIFICATION_SCHEDULE, dailySpendingTime: '21:30', quietHoursEnabled: false },
      });

      const result = await controller.updateSettings(request, {
        ...appDefaults,
        enabled: { ...appDefaults.enabled, 'weekly-digest': false },
        dailySpendingTime: ' 21:30 ',
        quietHoursEnabled: false,
      });

      expect(userPreferencesService.updateNotificationPreferencesForUser).toHaveBeenCalledWith(user, {
        switches: { ...resolveNotificationSettings(null), [NotificationType.WEEKLY_DIGEST]: false },
        schedule: {
          dailySpendingTime: '21:30',
          dailySavingsTime: '19:00',
          quietHoursEnabled: false,
          quietHoursStart: '22:00',
          quietHoursEnd: '07:00',
        },
      });
      expect(result.enabled['weekly-digest']).toBe(false);
      expect(result.dailySpendingTime).toBe('21:30');
    });

    it('accepts a partial update', async () => {
      userPreferencesService.updateNotificationPreferencesForUser.mockResolvedValue({
        settings: resolveNotificationSettings(null),
        schedule: DEFAULT_NOTIFICATION_SCHEDULE,
      });

      await controller.updateSettings(request, { enabled: { 'goal-achieved': false } });

      expect(userPreferencesService.updateNotificationPreferencesForUser).toHaveBeenCalledWith(user, {
        switches: { [NotificationType.GOAL_ACHIEVED]: false },
        schedule: {},
      });
    });

    it('rejects bad times, unknown types, non-boolean switches and unknown fields', async () => {
      await expect(controller.updateSettings(request, { dailySavingsTime: '7pm' })).rejects.toThrow(
        'Daily savings nudge time must be a time like 20:00.',
      );
      await expect(controller.updateSettings(request, { quietHoursEnd: '24:00' })).rejects.toThrow('Quiet hours end');
      await expect(controller.updateSettings(request, { enabled: { 'daily_spending_reminder': true } })).rejects.toThrow(
        'Unsupported notification type was provided.',
      );
      await expect(controller.updateSettings(request, { enabled: { 'daily-spending': 'yes' } })).rejects.toThrow(
        'Each notification switch must be on or off.',
      );
      await expect(controller.updateSettings(request, { quietHoursEnabled: 'true' })).rejects.toThrow('Quiet hours');
      await expect(controller.updateSettings(request, { userId: 'someone-else' })).rejects.toThrow(
        'Unsupported notification setting was provided.',
      );
      await expect(controller.updateSettings(request, [])).rejects.toThrow('Please send your notification settings.');
      expect(userPreferencesService.updateNotificationPreferencesForUser).not.toHaveBeenCalled();
    });
  });
});
