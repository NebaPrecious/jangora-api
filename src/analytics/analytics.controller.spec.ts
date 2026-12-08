import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
import { UsersService } from '../users/users.service';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

jest.mock('firebase-admin/auth', () => ({ getAuth: jest.fn() }));

describe('AnalyticsController', () => {
  let controller: AnalyticsController;
  const user = { id: 'user-id', firebaseUid: 'firebase-uid' };
  const request = { user: { uid: 'firebase-uid' } } as any;
  const usersService = { findByFirebaseUid: jest.fn() };
  const analyticsService = { getExpenseAnalytics: jest.fn(), getSavingsAnalytics: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AnalyticsController],
      providers: [
        { provide: UsersService, useValue: usersService },
        { provide: AnalyticsService, useValue: analyticsService },
        { provide: FirebaseAdminService, useValue: { verifyIdToken: jest.fn() } },
      ],
    }).compile();

    controller = module.get(AnalyticsController);
  });

  it('defaults the expense view to the month and passes the time zone on', async () => {
    analyticsService.getExpenseAnalytics.mockResolvedValue({ total: 1 });

    await expect(controller.getExpenseAnalytics(request, 'Africa/Douala')).resolves.toEqual({ total: 1 });

    expect(analyticsService.getExpenseAnalytics).toHaveBeenCalledWith(user, 'month', expect.any(Date), 'Africa/Douala');
  });

  it('passes a valid period on', async () => {
    await controller.getExpenseAnalytics(request, 'UTC', 'week');

    expect(analyticsService.getExpenseAnalytics).toHaveBeenCalledWith(user, 'week', expect.any(Date), 'UTC');
  });

  it('rejects an unknown period', async () => {
    await expect(controller.getExpenseAnalytics(request, 'UTC', 'year')).rejects.toBeInstanceOf(BadRequestException);
    expect(analyticsService.getExpenseAnalytics).not.toHaveBeenCalled();
  });

  it('returns savings analytics for the signed-in user only', async () => {
    analyticsService.getSavingsAnalytics.mockResolvedValue({ totalSaved: 5 });

    await expect(controller.getSavingsAnalytics(request, 'UTC')).resolves.toEqual({ totalSaved: 5 });

    expect(usersService.findByFirebaseUid).toHaveBeenCalledWith('firebase-uid');
    expect(analyticsService.getSavingsAnalytics).toHaveBeenCalledWith(user, expect.any(Date), 'UTC');
  });

  it('returns 404 when the signed-in user has not been synchronized', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(null);

    await expect(controller.getExpenseAnalytics(request, 'UTC')).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.getSavingsAnalytics(request, 'UTC')).rejects.toBeInstanceOf(NotFoundException);
  });
});
