import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { FirebaseAuthGuard } from '../auth/firebase-auth.guard';
import { UsersService } from '../users/users.service';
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
  let controller: NotificationsController;

  beforeEach(async () => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);

    const module = await Test.createTestingModule({
      controllers: [NotificationsController],
      providers: [
        { provide: NotificationsService, useValue: service },
        { provide: UsersService, useValue: usersService },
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
});
