import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { Notification } from './entities/notification.entity';
import { NotificationType, resolveNotificationSettings } from './notification-types';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  const user = { id: 'user-id' } as any;
  const input = {
    type: NotificationType.BUDGET_WARNING,
    title: 'Close to budget',
    body: 'Body',
    route: '/budget',
    dedupeKey: 'budget:2026-12:total:90',
  };

  const insertQuery: any = {};
  const repository = {
    createQueryBuilder: jest.fn(),
    findAndCount: jest.fn(),
    count: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
  };
  const preferences = { getNotificationSettingsForUser: jest.fn() };
  let service: NotificationsService;

  beforeEach(async () => {
    jest.resetAllMocks();
    ['insert', 'into', 'values', 'orIgnore', 'returning'].forEach((name) => (insertQuery[name] = jest.fn(() => insertQuery)));
    insertQuery.execute = jest.fn();
    repository.createQueryBuilder.mockReturnValue(insertQuery);
    preferences.getNotificationSettingsForUser.mockResolvedValue(resolveNotificationSettings(null));

    const module = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: getRepositoryToken(Notification), useValue: repository },
        { provide: UserPreferencesService, useValue: preferences },
      ],
    }).compile();

    service = module.get(NotificationsService);
  });

  describe('notify', () => {
    it('adds the notification and returns it', async () => {
      insertQuery.execute.mockResolvedValue({ raw: [{ id: 'n1', ...input }] });

      await expect(service.notify(user, input)).resolves.toEqual(expect.objectContaining({ id: 'n1' }));
      expect(insertQuery.values).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-id', dedupeKey: input.dedupeKey }));
      expect(insertQuery.orIgnore).toHaveBeenCalled();
    });

    it('returns null when the same event was already notified', async () => {
      insertQuery.execute.mockResolvedValue({ raw: [] });

      await expect(service.notify(user, input)).resolves.toBeNull();
    });

    it('does nothing when the user switched that type off', async () => {
      preferences.getNotificationSettingsForUser.mockResolvedValue({
        ...resolveNotificationSettings(null),
        [NotificationType.BUDGET_WARNING]: false,
      });

      await expect(service.notify(user, input)).resolves.toBeNull();
      expect(repository.createQueryBuilder).not.toHaveBeenCalled();
    });
  });

  it('lists newest first with the unread count and page details', async () => {
    repository.findAndCount.mockResolvedValue([[{ id: 'n1' }], 45]);
    repository.count.mockResolvedValue(3);

    const result = await service.findForUser(user, 2, 20);

    expect(repository.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-id' }, order: { createdAt: 'DESC' }, skip: 20, take: 20 }),
    );
    expect(result.meta).toEqual({ page: 2, limit: 20, total: 45, totalPages: 3, unreadCount: 3 });
  });

  describe('markReadForUser', () => {
    it('stamps an unread notification as read', async () => {
      repository.findOne.mockResolvedValue({ id: 'n1', readAt: null });
      repository.save.mockImplementation(async (value: any) => value);

      const result = await service.markReadForUser(user, 'n1');

      expect(result.readAt).toBeInstanceOf(Date);
    });

    it('leaves an already-read notification alone', async () => {
      const readAt = new Date('2026-12-01T00:00:00Z');
      repository.findOne.mockResolvedValue({ id: 'n1', readAt });

      await expect(service.markReadForUser(user, 'n1')).resolves.toEqual({ id: 'n1', readAt });
      expect(repository.save).not.toHaveBeenCalled();
    });

    it("404s for someone else's or a missing notification", async () => {
      repository.findOne.mockResolvedValue(null);

      await expect(service.markReadForUser(user, 'n1')).rejects.toBeInstanceOf(NotFoundException);
      expect(repository.findOne).toHaveBeenCalledWith({ where: { id: 'n1', userId: 'user-id' } });
    });
  });

  it('marks everything read and says how many changed', async () => {
    repository.update.mockResolvedValue({ affected: 4 });

    await expect(service.markAllReadForUser(user)).resolves.toEqual({ updated: 4 });
  });
});
