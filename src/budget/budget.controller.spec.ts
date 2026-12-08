import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
import { UsersService } from '../users/users.service';
import { BudgetController } from './budget.controller';
import { BudgetService } from './budget.service';

jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(),
}));

describe('BudgetController', () => {
  let controller: BudgetController;
  const user = { id: 'user-id', firebaseUid: 'firebase-uid' };
  const usersService = {
    findByFirebaseUid: jest.fn(),
  };
  const budgetService = {
    getCurrentBudgetForUser: jest.fn(),
    upsertCurrentBudgetForUser: jest.fn(),
    getEvaluationForUser: jest.fn(),
  };
  const request = { user: { uid: 'firebase-uid' } } as any;

  beforeEach(async () => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [BudgetController],
      providers: [
        { provide: UsersService, useValue: usersService },
        { provide: BudgetService, useValue: budgetService },
        { provide: FirebaseAdminService, useValue: { verifyIdToken: jest.fn() } },
      ],
    }).compile();

    controller = module.get<BudgetController>(BudgetController);
  });

  it('returns the current budget for the authenticated user', async () => {
    budgetService.getCurrentBudgetForUser.mockResolvedValue({ id: 'budget-id', userId: user.id });

    await expect(controller.getBudget(request, 'Africa/Douala')).resolves.toEqual({ id: 'budget-id', userId: user.id });
    expect(usersService.findByFirebaseUid).toHaveBeenCalledWith('firebase-uid');
  });

  it('rejects an update with no fields', async () => {
    await expect(controller.updateBudget(request, {}, 'Africa/Douala')).rejects.toBeInstanceOf(BadRequestException);
    expect(budgetService.upsertCurrentBudgetForUser).not.toHaveBeenCalled();
  });

  it('rejects an unsupported field', async () => {
    await expect(controller.updateBudget(request, { totalBudget: 100, notReal: true } as any, 'Africa/Douala')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('normalizes and forwards a valid budget update', async () => {
    budgetService.upsertCurrentBudgetForUser.mockResolvedValue({ id: 'budget-id' });

    await expect(
      controller.updateBudget(request, {
        totalBudget: 500,
        currency: 'xaf',
        categoryBudgets: { Food: 100, Transport: '50.5' },
      }, 'Africa/Douala'),
    ).resolves.toEqual({ id: 'budget-id' });

    expect(budgetService.upsertCurrentBudgetForUser).toHaveBeenCalledWith(
      user,
      {
        totalBudget: '500.00',
        currency: 'XAF',
        categoryBudgets: { Food: '100.00', Transport: '50.50' },
      },
      expect.any(Date),
      'Africa/Douala',
    );
  });

  it('rejects an invalid category in categoryBudgets', async () => {
    await expect(
      controller.updateBudget(request, { categoryBudgets: { NotACategory: 10 } } as any, 'Africa/Douala'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a negative budget amount', async () => {
    await expect(controller.updateBudget(request, { totalBudget: -5 }, 'Africa/Douala')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns the budget evaluation for the authenticated user', async () => {
    budgetService.getEvaluationForUser.mockResolvedValue({ status: 'on-track', categories: [] });

    await expect(controller.getEvaluation(request, 'Africa/Douala')).resolves.toEqual({ status: 'on-track', categories: [] });
  });

  it('throws when the authenticated user has not been synchronized', async () => {
    usersService.findByFirebaseUid.mockResolvedValue(null);

    await expect(controller.getBudget(request, 'Africa/Douala')).rejects.toBeInstanceOf(NotFoundException);
  });
});
