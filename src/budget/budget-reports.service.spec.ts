import { BadRequestException } from '@nestjs/common';

import { BudgetReportsService } from './budget-reports.service';

describe('BudgetReportsService', () => {
  const user = { id: 'user-id' } as any;
  // Thursday 3 December 2026.
  const now = new Date('2026-12-03T10:00:00Z');
  const budgetRepository = { findOne: jest.fn(), find: jest.fn() };
  const budgetService = { resolveCurrency: jest.fn(), languageFor: jest.fn() };
  const expensesService = { getSpendingForPeriod: jest.fn() };
  let service: BudgetReportsService;

  const spending = (total: number, byCategory: Record<string, number> = {}) => ({ total, byCategory: new Map(Object.entries(byCategory)) });
  const budget = (year: number, month: number, totalBudget: string, categoryBudgets = {}) => ({ year, month, currency: 'XAF', totalBudget, categoryBudgets });

  beforeEach(() => {
    jest.resetAllMocks();
    budgetService.resolveCurrency.mockImplementation(async (_user: unknown, currency?: string) => currency ?? 'XAF');
    budgetService.languageFor.mockResolvedValue('en');
    budgetRepository.find.mockResolvedValue([]);
    expensesService.getSpendingForPeriod.mockResolvedValue(spending(0));
    service = new BudgetReportsService(budgetRepository as any, budgetService as any, expensesService as any);
  });

  describe('monthly', () => {
    it('compares a past month with the budget that was set for it', async () => {
      budgetRepository.findOne.mockResolvedValue(budget(2026, 11, '100000.00', { Food: '30000.00' }));
      budgetRepository.find.mockResolvedValue([budget(2026, 11, '100000.00'), budget(2026, 9, '90000.00'), budget(2026, 10, '0.00')]);
      expensesService.getSpendingForPeriod.mockResolvedValue(spending(80000, { Food: 35000 }));

      const report = await service.getMonthlyReport(user, '2026-11', now);

      expect(report).toEqual(
        expect.objectContaining({
          period: 'month', currency: 'XAF', from: '2026-11-01', to: '2026-11-30', hasBudget: true,
          totalBudget: 100000, totalSpent: 80000, totalRemaining: 20000, status: 'warning',
          availablePeriods: ['2026-12', '2026-11', '2026-09'],
        }),
      );
      expect(report.categories[0]).toEqual(expect.objectContaining({ category: 'Food', budget: 30000, spent: 35000, status: 'over' }));
      expect(expensesService.getSpendingForPeriod).toHaveBeenCalledWith(user, new Date('2026-11-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'), 'XAF');
    });

    it('defaults to the current month and handles December ending the year', async () => {
      budgetRepository.findOne.mockResolvedValue(null);

      const report = await service.getMonthlyReport(user, undefined, now);

      expect(report).toEqual(expect.objectContaining({ from: '2026-12-01', to: '2026-12-31', hasBudget: false, totalBudget: 0 }));
      expect(expensesService.getSpendingForPeriod).toHaveBeenCalledWith(user, new Date('2026-12-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z'), 'XAF');
    });

    it("writes the suggestions in the user's language", async () => {
      budgetService.languageFor.mockResolvedValue('fr');
      budgetRepository.findOne.mockResolvedValue(budget(2026, 11, '100000.00', { Food: '30000.00' }));
      expensesService.getSpendingForPeriod.mockResolvedValue(spending(80000, { Food: 35000 }));

      const report = await service.getMonthlyReport(user, '2026-11', now);

      expect(report.suggestions[0]).toContain('budget Alimentation');
    });

    it('reports only the requested currency', async () => {
      budgetRepository.findOne.mockResolvedValue(null);

      await service.getMonthlyReport(user, '2026-11', now, 'UTC', 'EUR');

      expect(budgetRepository.findOne).toHaveBeenCalledWith({ where: { userId: user.id, currency: 'EUR', year: 2026, month: 11 } });
      expect(expensesService.getSpendingForPeriod).toHaveBeenCalledWith(user, expect.any(Date), expect.any(Date), 'EUR');
    });

    it.each(['2026-13', '2026-1', 'November', '2026-11-01'])('rejects the month "%s"', async (month) => {
      await expect(service.getMonthlyReport(user, month, now)).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('weekly', () => {
    it("pro-rates the month's budget over the week's days", async () => {
      // 7 days of December (31 days): 62,000 a month is 2,000 a day.
      budgetRepository.findOne.mockImplementation(async ({ where }: any) =>
        where.month === 12 ? budget(2026, 12, '62000.00', { Food: '31000.00' }) : null,
      );
      expensesService.getSpendingForPeriod.mockResolvedValue(spending(15000, { Food: 9000 }));

      const report = await service.getWeeklyReport(user, '2026-11-30', now);

      // Mon 30 Nov – Sun 6 Dec: one day of November (no budget) and six of December.
      expect(report.from).toBe('2026-11-30');
      expect(report.to).toBe('2026-12-06');
      expect(report.totalBudget).toBe(12000);
      expect(report.categories[0]).toEqual(expect.objectContaining({ category: 'Food', budget: 6000, spent: 9000, status: 'over' }));
      expect(report.suggestions.join(' ')).toContain('weekly');
    });

    it("includes the user's custom categories", async () => {
      budgetRepository.findOne.mockImplementation(async ({ where }: any) =>
        where.month === 12 ? budget(2026, 12, '0.00', { Church: '3100.00', 'Food & Drinks': '0.00' }) : null,
      );
      expensesService.getSpendingForPeriod.mockResolvedValue(spending(100, { Church: 100 }));

      const report = await service.getWeeklyReport(user, '2026-11-30', now);

      expect(report.categories).toEqual([expect.objectContaining({ category: 'Church', budget: 600, spent: 100 })]);
    });

    it('uses both months for a week that spans two', async () => {
      budgetRepository.findOne.mockImplementation(async ({ where }: any) =>
        where.month === 11 ? budget(2026, 11, '30000.00') : budget(2026, 12, '31000.00'),
      );

      const report = await service.getWeeklyReport(user, '2026-11-30', now);

      // 1 November day at 1,000 + 6 December days at 1,000.
      expect(report.totalBudget).toBe(7000);
    });

    it('turns any day of the week into its Monday, and defaults to the current week', async () => {
      budgetRepository.findOne.mockResolvedValue(null);

      expect((await service.getWeeklyReport(user, '2026-12-03', now)).from).toBe('2026-11-30');
      expect((await service.getWeeklyReport(user, '2026-12-06', now)).from).toBe('2026-11-30');
      expect((await service.getWeeklyReport(user, undefined, now)).from).toBe('2026-11-30');
    });

    it('says there is no budget to compare with when none was set', async () => {
      budgetRepository.findOne.mockResolvedValue(null);

      await expect(service.getWeeklyReport(user, undefined, now)).resolves.toEqual(expect.objectContaining({ hasBudget: false, totalBudget: 0 }));
    });

    it('lists weeks newest first, starting with the current one', async () => {
      budgetRepository.findOne.mockResolvedValue(null);

      const { availablePeriods } = await service.getWeeklyReport(user, undefined, now);

      expect(availablePeriods[0]).toBe('2026-11-30');
      expect([...availablePeriods].sort().reverse()).toEqual(availablePeriods);
    });

    it.each(['2026-W49', 'last week', '2026-12'])('rejects the week "%s"', async (week) => {
      await expect(service.getWeeklyReport(user, week, now)).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
