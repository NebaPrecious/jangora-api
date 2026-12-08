import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
import { UsersService } from '../users/users.service';
import { DailyTipService } from './daily-tip.service';
import { InsightsController } from './insights.controller';

jest.mock('firebase-admin/auth', () => ({ getAuth: jest.fn() }));

describe('InsightsController', () => {
  let controller: InsightsController;
  const user = { id: 'user-id' };
  const usersService = { findByFirebaseUid: jest.fn() };
  const dailyTipService = { getTipForUser: jest.fn() };
  const request = { user: { uid: 'firebase-uid' } } as any;
  const today = new Date().toISOString().slice(0, 10);

  beforeEach(async () => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [InsightsController],
      providers: [
        { provide: UsersService, useValue: usersService },
        { provide: DailyTipService, useValue: dailyTipService },
        { provide: FirebaseAdminService, useValue: { verifyIdToken: jest.fn() } },
      ],
    }).compile();

    controller = module.get(InsightsController);
  });

  it("returns today's tip for the user's local date", async () => {
    dailyTipService.getTipForUser.mockResolvedValue({ date: today, tip: 'Nice.' });

    await expect(controller.getDailyTip(request, today, 'Africa/Douala')).resolves.toEqual({ date: today, tip: 'Nice.' });
    expect(dailyTipService.getTipForUser).toHaveBeenCalledWith(user, today, 'Africa/Douala');
  });

  it('rejects a missing, malformed or far-away date', async () => {
    await expect(controller.getDailyTip(request, undefined, 'Africa/Douala')).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.getDailyTip(request, '08/12/2026', 'Africa/Douala')).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.getDailyTip(request, '2020-01-01', 'Africa/Douala')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('404s when the user has not been synchronized', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(null);
    await expect(controller.getDailyTip(request, today, 'Africa/Douala')).rejects.toBeInstanceOf(NotFoundException);
  });
});
