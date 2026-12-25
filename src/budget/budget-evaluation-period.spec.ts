import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { CategoriesService } from '../categories/categories.service';
import { FirebaseAdminService } from '../firebase-admin/firebase-admin.service';
import { UsersService } from '../users/users.service';
import { BudgetCarryOverService } from './budget-carry-over.service';
import { budgetPeriodFields, monthBounds } from './budget-period';
import { BudgetReportsService } from './budget-reports.service';
import { BudgetController } from './budget.controller';
import { BudgetService } from './budget.service';

jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(),
}));

const spending = (total: number, byCategory: Record<string, number> = {}) => ({
  total,
  byCategory: new Map(Object.entries(byCategory)),
});

describe('budget evaluation period fields', () => {
  describe('budgetPeriodFields', () => {
    it('counts today in the days left and splits what is left across them', () => {
      expect(budgetPeriodFields('month', '2026-12-01', '2026-12-31', '2026-12-25', 7000)).toEqual({
        period: 'month',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        daysLeft: 7,
        dailyAllowance: 1000,
        remaining: 7000,
      });
    });

    it('rounds the allowance to 2 decimals and gives 1 day on the last day', () => {
      expect(budgetPeriodFields('week', '2026-12-21', '2026-12-27', '2026-12-25', 1000).dailyAllowance).toBe(333.33);
      expect(budgetPeriodFields('week', '2026-12-21', '2026-12-27', '2026-12-27', 50).daysLeft).toBe(1);
    });

    it('allows nothing per day once over budget, but keeps the negative remaining', () => {
      expect(budgetPeriodFields('month', '2026-12-01', '2026-12-31', '2026-12-10', -500)).toEqual(
        expect.objectContaining({ remaining: -500, dailyAllowance: 0, daysLeft: 22 }),
      );
    });

    it('knows the last day of each month, leap years included', () => {
      expect(monthBounds(2028, 2)).toEqual({ start: '2028-02-01', end: '2028-02-29' });
      expect(monthBounds(2026, 12)).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    });
  });

  describe('BudgetService month evaluation', () => {
    const user = { id: 'user-id' } as any;
    const budgetRepository = { findOne: jest.fn(), save: jest.fn(), create: jest.fn(), find: jest.fn() };
    const expensesService = { getSpendingForPeriod: jest.fn() };
    const userPreferencesService = { getForUser: jest.fn(), getLanguageForUser: jest.fn() };
    let service: BudgetService;

    beforeEach(() => {
      jest.resetAllMocks();
      userPreferencesService.getForUser.mockResolvedValue({ preferredCurrency: 'XAF' });
      userPreferencesService.getLanguageForUser.mockResolvedValue('en');
      service = new BudgetService(budgetRepository as any, expensesService as any, userPreferencesService as any);
    });

    it('adds the month, days left (today included, local time) and the daily allowance', async () => {
      budgetRepository.findOne.mockResolvedValue({
        month: 12,
        year: 2026,
        currency: 'XAF',
        totalBudget: '100000.00',
        categoryBudgets: {},
        carryOverEnabled: false,
      });
      expensesService.getSpendingForPeriod.mockResolvedValue(spending(30000));

      // 23:30 UTC on 24 Dec is already 25 Dec in Douala.
      const evaluation = await service.getEvaluationForUser(user, new Date('2026-12-24T23:30:00Z'), 'Africa/Douala');

      expect(evaluation).toEqual(
        expect.objectContaining({
          month: 12,
          year: 2026,
          totalRemaining: 70000,
          remaining: 70000,
          status: 'on-track',
          period: 'month',
          periodStart: '2026-12-01',
          periodEnd: '2026-12-31',
          daysLeft: 7,
          dailyAllowance: 10000,
        }),
      );
    });
  });

  describe('BudgetReportsService week evaluation', () => {
    const user = { id: 'user-id' } as any;
    // Friday 25 December 2026.
    const now = new Date('2026-12-25T10:00:00Z');
    const budgetRepository = { findOne: jest.fn(), find: jest.fn() };
    const budgetService = { resolveCurrency: jest.fn(), languageFor: jest.fn(), getCurrentBudgetForUser: jest.fn() };
    const expensesService = { getSpendingForPeriod: jest.fn() };
    let service: BudgetReportsService;

    beforeEach(() => {
      jest.resetAllMocks();
      budgetService.resolveCurrency.mockImplementation(async (_user: unknown, currency?: string) => currency ?? 'XAF');
      budgetService.languageFor.mockResolvedValue('en');
      budgetService.getCurrentBudgetForUser.mockResolvedValue({ month: 12, year: 2026, currency: 'XAF', carryOverEnabled: true });
      service = new BudgetReportsService(budgetRepository as any, budgetService as any, expensesService as any);
    });

    it('uses the same pro-rated weekly budget as the weekly report', async () => {
      // 31 days in December: 7 days are 7/31 of the month's budget.
      budgetRepository.findOne.mockResolvedValue({
        year: 2026,
        month: 12,
        currency: 'XAF',
        totalBudget: '31000.00',
        categoryBudgets: { Food: '3100.00' },
      });
      expensesService.getSpendingForPeriod.mockResolvedValue(spending(4000, { Food: 900 }));

      const [evaluation, report] = await Promise.all([
        service.getWeekEvaluation(user, now, 'UTC'),
        service.getWeeklyReport(user, undefined, now, 'UTC'),
      ]);

      expect(evaluation).toEqual(
        expect.objectContaining({
          month: 12,
          year: 2026,
          carryOverEnabled: true,
          currency: 'XAF',
          totalBudget: report.totalBudget,
          totalSpent: report.totalSpent,
          totalRemaining: report.totalRemaining,
          percentUsed: report.percentUsed,
          status: report.status,
          categories: report.categories,
          period: 'week',
          periodStart: '2026-12-21',
          periodEnd: '2026-12-27',
          daysLeft: 3,
        }),
      );
      expect(evaluation.totalBudget).toBe(7000);
      expect(evaluation.remaining).toBe(3000);
      expect(evaluation.dailyAllowance).toBe(1000);
      expect(evaluation.categories[0]).toEqual(expect.objectContaining({ category: 'Food', budget: 700, spent: 900, status: 'over' }));
    });

    it('creates the current month budget first, in the requested currency', async () => {
      budgetService.getCurrentBudgetForUser.mockResolvedValue({ month: 12, year: 2026, currency: 'EUR', carryOverEnabled: false });
      budgetRepository.findOne.mockResolvedValue(null);
      expensesService.getSpendingForPeriod.mockResolvedValue(spending(0));

      const evaluation = await service.getWeekEvaluation(user, now, 'UTC', 'EUR');

      expect(budgetService.getCurrentBudgetForUser).toHaveBeenCalledWith(user, now, 'UTC', 'EUR');
      expect(evaluation).toEqual(expect.objectContaining({ currency: 'EUR', totalBudget: 0, dailyAllowance: 0 }));
    });
  });

  describe('GET /budget/evaluation?period=', () => {
    const user = { id: 'user-id' };
    const request = { user: { uid: 'firebase-uid' } } as any;
    const budgetService = { getEvaluationForUser: jest.fn() };
    const reportsService = { getWeekEvaluation: jest.fn() };
    const usersService = { findByFirebaseUid: jest.fn() };
    let controller: BudgetController;

    beforeEach(async () => {
      jest.resetAllMocks();
      usersService.findByFirebaseUid.mockResolvedValue(user);

      const module = await Test.createTestingModule({
        controllers: [BudgetController],
        providers: [
          { provide: UsersService, useValue: usersService },
          { provide: BudgetService, useValue: budgetService },
          { provide: BudgetCarryOverService, useValue: {} },
          { provide: BudgetReportsService, useValue: reportsService },
          { provide: CategoriesService, useValue: {} },
          { provide: FirebaseAdminService, useValue: { verifyIdToken: jest.fn() } },
        ],
      }).compile();

      controller = module.get(BudgetController);
    });

    it('defaults to the month', async () => {
      await controller.getEvaluation(request, 'Africa/Douala');
      await controller.getEvaluation(request, 'Africa/Douala', undefined, 'month');

      expect(budgetService.getEvaluationForUser).toHaveBeenCalledTimes(2);
      expect(budgetService.getEvaluationForUser).toHaveBeenCalledWith(user, expect.any(Date), 'Africa/Douala', undefined);
      expect(reportsService.getWeekEvaluation).not.toHaveBeenCalled();
    });

    it('evaluates the current week with the normalized currency', async () => {
      await controller.getEvaluation(request, 'UTC', 'eur', 'week');

      expect(reportsService.getWeekEvaluation).toHaveBeenCalledWith(user, expect.any(Date), 'UTC', 'EUR');
      expect(budgetService.getEvaluationForUser).not.toHaveBeenCalled();
    });

    it('rejects any other period', async () => {
      await expect(controller.getEvaluation(request, 'UTC', undefined, 'year')).rejects.toThrow(BadRequestException);
    });
  });
});
