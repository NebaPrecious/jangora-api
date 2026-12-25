import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { CategoriesService } from '../categories/categories.service';
import { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
import { UsersService } from '../users/users.service';
import { BudgetCarryOverService } from './budget-carry-over.service';
import { BudgetReportsService } from './budget-reports.service';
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
    getBudgetCurrenciesForUser: jest.fn(),
  };
  const carryOverService = { getOffer: jest.fn(), moveToSavings: jest.fn(), dismiss: jest.fn() };
  const reportsService = { getMonthlyReport: jest.fn(), getWeeklyReport: jest.fn() };
  const request = { user: { uid: 'firebase-uid' } } as any;
  const categoriesRepository = { find: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    usersService.findByFirebaseUid.mockResolvedValue(user);
    categoriesRepository.find.mockResolvedValue([{ id: 'cat-1', userId: user.id, name: 'Church', nameKey: 'church', color: '#2A9D8F' }]);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [BudgetController],
      providers: [
        { provide: UsersService, useValue: usersService },
        { provide: BudgetService, useValue: budgetService },
        { provide: BudgetCarryOverService, useValue: carryOverService },
        { provide: BudgetReportsService, useValue: reportsService },
        { provide: CategoriesService, useValue: new CategoriesService(categoriesRepository as any) },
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
        categoryBudgets: { 'Food & Drinks': 100, Transportation: '50.5' },
      }, 'Africa/Douala'),
    ).resolves.toEqual({ id: 'budget-id' });

    expect(budgetService.upsertCurrentBudgetForUser).toHaveBeenCalledWith(
      user,
      {
        totalBudget: '500.00',
        currency: 'XAF',
        categoryBudgets: { 'Food & Drinks': '100.00', Transportation: '50.50' },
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

  it("accepts the user's custom categories and old or differently-cased names, stored canonically", async () => {
    budgetService.upsertCurrentBudgetForUser.mockResolvedValue({ id: 'budget-id' });

    await controller.updateBudget(
      request,
      { categoryBudgets: { church: 20, 'health': '5', Food: 100, 'food & drinks': '50.5', Bills: 0 } },
      'Africa/Douala',
    );

    expect(budgetService.upsertCurrentBudgetForUser).toHaveBeenCalledWith(
      user,
      // "Food" and "food & drinks" are the same category: added up.
      { categoryBudgets: { Church: '20.00', Health: '5.00', 'Food & Drinks': '150.50', Housing: '0.00' } },
      expect.any(Date),
      'Africa/Douala',
    );
  });

  it('accepts an empty categoryBudgets (clears every category budget)', async () => {
    budgetService.upsertCurrentBudgetForUser.mockResolvedValue({ id: 'budget-id' });

    await controller.updateBudget(request, { categoryBudgets: {} }, 'Africa/Douala');

    expect(budgetService.upsertCurrentBudgetForUser).toHaveBeenCalledWith(user, { categoryBudgets: {} }, expect.any(Date), 'Africa/Douala');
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

  it('accepts the carry-over switch and rejects a non-boolean one', async () => {
    budgetService.upsertCurrentBudgetForUser.mockResolvedValue({ id: 'budget-id' });

    await controller.updateBudget(request, { carryOverEnabled: true }, 'UTC');
    expect(budgetService.upsertCurrentBudgetForUser).toHaveBeenCalledWith(
      user,
      { carryOverEnabled: true },
      expect.any(Date),
      'UTC',
    );

    await expect(controller.updateBudget(request, { carryOverEnabled: 'yes' }, 'UTC')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('passes a normalized currency query on, and rejects a malformed one', async () => {
    budgetService.getEvaluationForUser.mockResolvedValue({});

    await controller.getEvaluation(request, 'UTC', 'eur');
    expect(budgetService.getEvaluationForUser).toHaveBeenCalledWith(user, expect.any(Date), 'UTC', 'EUR');

    await controller.getEvaluation(request, 'UTC');
    expect(budgetService.getEvaluationForUser).toHaveBeenLastCalledWith(user, expect.any(Date), 'UTC', undefined);

    await expect(controller.getEvaluation(request, 'UTC', 'EURO')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lists the budget currencies', async () => {
    budgetService.getBudgetCurrenciesForUser.mockResolvedValue({ preferredCurrency: 'XAF', currencies: ['XAF'] });

    await expect(controller.getCurrencies(request, 'UTC')).resolves.toEqual({ preferredCurrency: 'XAF', currencies: ['XAF'] });
  });

  it('offers, moves and dismisses the carry-over for the authenticated user', async () => {
    carryOverService.getOffer.mockResolvedValue({ available: true });
    carryOverService.moveToSavings.mockResolvedValue({ amount: 5, currency: 'XAF' });

    await expect(controller.getCarryOver(request, 'UTC', 'xaf')).resolves.toEqual({ available: true });
    await expect(controller.moveCarryOver(request, 'UTC', 'xaf')).resolves.toEqual({ amount: 5, currency: 'XAF' });
    await controller.dismissCarryOver(request, 'UTC', 'xaf');

    expect(carryOverService.getOffer).toHaveBeenCalledWith(user, expect.any(Date), 'UTC', 'XAF');
    expect(carryOverService.moveToSavings).toHaveBeenCalledWith(user, expect.any(Date), 'UTC', 'XAF');
    expect(carryOverService.dismiss).toHaveBeenCalledWith(user, expect.any(Date), 'UTC', 'XAF');
  });

  it('forwards report requests with the month or week and currency', async () => {
    reportsService.getMonthlyReport.mockResolvedValue({ period: 'monthly' });
    reportsService.getWeeklyReport.mockResolvedValue({ period: 'weekly' });

    await controller.getMonthlyReport(request, 'UTC', '2026-11', 'eur');
    await controller.getWeeklyReport(request, 'UTC', '2026-11-30');

    expect(reportsService.getMonthlyReport).toHaveBeenCalledWith(user, '2026-11', expect.any(Date), 'UTC', 'EUR');
    expect(reportsService.getWeeklyReport).toHaveBeenCalledWith(user, '2026-11-30', expect.any(Date), 'UTC', undefined);
  });
});
