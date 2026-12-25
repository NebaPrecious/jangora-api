import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
import { UsersService } from '../users/users.service';
import { SavingsController } from './savings.controller';
import { SavingsService } from './savings.service';
import { StreakService } from './streak.service';

jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(),
}));

describe('SavingsController', () => {
  let controller: SavingsController;
  const user = { id: 'user-id', firebaseUid: 'firebase-uid' };
  const usersService = {
    findByFirebaseUid: jest.fn(),
  };
  const savingsService = {
    createGoalForUser: jest.fn(),
    findGoalsForUser: jest.fn(),
    findGoalForUser: jest.fn(),
    updateGoalForUser: jest.fn(),
    deleteGoalForUser: jest.fn(),
    addDepositForUser: jest.fn(),
    completeGoalForUser: jest.fn(),
    createDailySavingsForUser: jest.fn(),
    upsertDailyPlanForUser: jest.fn(),
    getDailySavingsForUser: jest.fn(),
    getSummaryForUser: jest.fn(),
  };
  const streakService = { getSummaryForUser: jest.fn(), savePlanForUser: jest.fn() };
  const request = { user: { uid: 'firebase-uid' } } as any;
  const id = '11111111-1111-4111-8111-111111111111';

  beforeEach(async () => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [SavingsController],
      providers: [
        { provide: UsersService, useValue: usersService },
        { provide: SavingsService, useValue: savingsService },
        { provide: StreakService, useValue: streakService },
        { provide: FirebaseAdminService, useValue: { verifyIdToken: jest.fn() } },
      ],
    }).compile();

    controller = module.get<SavingsController>(SavingsController);
  });

  it('creates a savings goal for the authenticated user only', async () => {
    savingsService.createGoalForUser.mockResolvedValue({ id, userId: user.id });

    await expect(
      controller.createGoal(request, {
        name: ' Emergency Fund ',
        targetAmount: 100000,
        currency: 'xaf',
        targetDate: '2026-12-31',
      }),
    ).resolves.toEqual({ id, userId: user.id });

    expect(usersService.findByFirebaseUid).toHaveBeenCalledWith('firebase-uid');
    expect(savingsService.createGoalForUser).toHaveBeenCalledWith(user, {
      name: 'Emergency Fund',
      targetAmount: '100000.00',
      currency: 'XAF',
      targetDate: '2026-12-31',
    });
  });

  it('uses user-scoped goal read, update, delete, deposit, and completion', async () => {
    savingsService.findGoalForUser.mockResolvedValue({ id });
    savingsService.updateGoalForUser.mockResolvedValue({ id, name: 'Trip' });
    savingsService.deleteGoalForUser.mockResolvedValue(undefined);
    savingsService.addDepositForUser.mockResolvedValue({ goal: { id }, entry: { id: 'entry' } });
    savingsService.completeGoalForUser.mockResolvedValue({ id, isCompleted: true });

    await controller.getGoal(request, id);
    await controller.updateGoal(request, id, { name: 'Trip' });
    await controller.addGoalDeposit(request, id, { amount: '2500', currency: 'xaf', date: '2026-07-22' });
    await controller.completeGoal(request, id);
    await controller.deleteGoal(request, id);

    expect(savingsService.findGoalForUser).toHaveBeenCalledWith(user, id);
    expect(savingsService.updateGoalForUser).toHaveBeenCalledWith(user, id, { name: 'Trip' });
    expect(savingsService.addDepositForUser).toHaveBeenCalledWith(user, id, {
      amount: '2500.00',
      currency: 'XAF',
      date: '2026-07-22',
      note: null,
    });
    expect(savingsService.completeGoalForUser).toHaveBeenCalledWith(user, id);
    expect(savingsService.deleteGoalForUser).toHaveBeenCalledWith(user, id);
  });

  it('saves daily entries and daily settings without accepting ownership fields', async () => {
    savingsService.createDailySavingsForUser.mockResolvedValue({ id: 'entry-id' });
    savingsService.upsertDailyPlanForUser.mockResolvedValue({ id: 'plan-id' });

    await expect(
      controller.saveDaily(request, {
        goalId: id,
        amount: '500',
        currency: 'XAF',
        date: '2026-07-22',
        note: 'Today',
      }),
    ).resolves.toEqual({ id: 'entry-id' });

    await expect(
      controller.saveDaily(request, {
        isDailyModeEnabled: true,
        dailyTargetAmount: '500',
        currency: 'XAF',
        reminderTime: '08:30',
      }),
    ).resolves.toEqual({ id: 'plan-id' });

    expect(savingsService.createDailySavingsForUser).toHaveBeenCalledWith(user, {
      goalId: id,
      amount: '500.00',
      currency: 'XAF',
      date: '2026-07-22',
      note: 'Today',
    });
    expect(savingsService.upsertDailyPlanForUser).toHaveBeenCalledWith(user, {
      isEnabled: true,
      dailyTargetAmount: '500.00',
      currency: 'XAF',
      reminderTime: '08:30',
    });
  });

  it('returns list, daily state, and summary for authenticated user', async () => {
    savingsService.findGoalsForUser.mockResolvedValue([]);
    savingsService.getDailySavingsForUser.mockResolvedValue({ entries: [] });
    savingsService.getSummaryForUser.mockResolvedValue({ totalSaved: 0 });

    await expect(controller.getGoals(request)).resolves.toEqual([]);
    await expect(controller.getDaily(request)).resolves.toEqual({ entries: [] });
    await expect(controller.getSummary(request)).resolves.toEqual({ totalSaved: 0 });
  });

  it('returns 404 for invalid ids and other-user access', async () => {
    await expect(controller.getGoal(request, 'not-an-id')).rejects.toBeInstanceOf(NotFoundException);

    savingsService.findGoalForUser.mockRejectedValue(new NotFoundException('Savings goal was not found.'));
    await expect(controller.getGoal(request, id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects malformed target, amount, currency, dates, reminder time, and unsupported fields', async () => {
    await expect(controller.createGoal(request, { name: 'A', targetAmount: '100', currency: 'XAF' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(controller.createGoal(request, { name: 'Goal', targetAmount: '-1', currency: 'XAF' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(controller.createGoal(request, { name: 'Goal', targetAmount: '100', currency: 'XA' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      controller.createGoal(request, { name: 'Goal', targetAmount: '100', currency: 'XAF', targetDate: 'bad-date' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.createGoal(request, { name: 'Goal', targetAmount: '100', currency: 'XAF', userId: 'bad' } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(controller.addGoalDeposit(request, id, { amount: '0', currency: 'XAF', date: '2026-07-22' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(controller.saveDaily(request, { isDailyModeEnabled: true, reminderTime: '25:00' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('does not create records for repeated reads', async () => {
    savingsService.findGoalsForUser.mockResolvedValue([]);

    await controller.getGoals(request);
    await controller.getGoals(request);

    expect(savingsService.createGoalForUser).not.toHaveBeenCalled();
    expect(savingsService.createDailySavingsForUser).not.toHaveBeenCalled();
  });

  describe('savings streak', () => {
    it('returns the streak in the time zone the app sent', async () => {
      streakService.getSummaryForUser.mockResolvedValue({ currentStreak: 2 });

      await expect(controller.getStreak(request, 'Africa/Douala')).resolves.toEqual({ currentStreak: 2 });
      expect(streakService.getSummaryForUser).toHaveBeenCalledWith(user, expect.any(Date), 'Africa/Douala');
    });

    it('saves a plan with a normalized target, defaulting to no target', async () => {
      streakService.savePlanForUser.mockResolvedValue({ frequency: 'daily' });

      await controller.saveStreakPlan(request, { frequency: 'daily', targetAmount: 500 }, 'UTC');
      await controller.saveStreakPlan(request, { frequency: 'monthly', targetAmount: '1250.5' }, 'UTC');
      await controller.saveStreakPlan(request, { frequency: 'weekly' }, 'UTC');

      expect(streakService.savePlanForUser.mock.calls.map(([, input]) => input)).toEqual([
        { frequency: 'daily', targetAmount: '500.00' },
        { frequency: 'monthly', targetAmount: '1250.50' },
        { frequency: 'weekly', targetAmount: '0.00' },
      ]);
      expect(streakService.savePlanForUser).toHaveBeenCalledWith(user, expect.anything(), expect.any(Date), 'UTC');
    });

    it('rejects a bad rhythm, a negative or malformed target and unknown fields', async () => {
      await expect(controller.saveStreakPlan(request, { frequency: 'yearly', targetAmount: 0 }, 'UTC')).rejects.toThrow(
        'Please choose daily, weekly or monthly.',
      );
      await expect(controller.saveStreakPlan(request, { frequency: 'daily', targetAmount: -5 }, 'UTC')).rejects.toThrow(
        BadRequestException,
      );
      await expect(controller.saveStreakPlan(request, { frequency: 'daily', targetAmount: '1.234' }, 'UTC')).rejects.toThrow(
        BadRequestException,
      );
      await expect(controller.saveStreakPlan(request, { frequency: 'daily', userId: 'other' }, 'UTC')).rejects.toThrow(
        'Unsupported savings plan field was provided.',
      );
      await expect(controller.saveStreakPlan(request, null, 'UTC')).rejects.toThrow(BadRequestException);
      expect(streakService.savePlanForUser).not.toHaveBeenCalled();
    });
  });
});
