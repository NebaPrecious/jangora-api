import { BadRequestException } from '@nestjs/common';

import { DailySavings } from '../savings/entities/daily-savings.entity';
import { BudgetCarryOverService } from './budget-carry-over.service';
import { Budget } from './entities/budget.entity';

describe('BudgetCarryOverService', () => {
  const user = { id: 'user-id' } as any;
  // 3 December: the offer is about November.
  const now = new Date('2026-12-03T10:00:00Z');
  const manager = { findOne: jest.fn(), create: jest.fn(), save: jest.fn() };
  const budgetRepository = {
    findOne: jest.fn(),
    save: jest.fn(),
    manager: { transaction: jest.fn() },
  };
  const budgetService = { resolveCurrency: jest.fn() };
  const expensesService = { getSpendingForPeriod: jest.fn() };
  let service: BudgetCarryOverService;

  const november = (overrides: Partial<Budget> = {}) =>
    ({ userId: user.id, year: 2026, month: 11, currency: 'XAF', totalBudget: '100000.00', carryOverEnabled: true, carryOverResolvedAt: null, ...overrides }) as Budget;

  beforeEach(() => {
    jest.resetAllMocks();
    budgetService.resolveCurrency.mockImplementation(async (_user: unknown, currency?: string) => currency ?? 'XAF');
    budgetRepository.manager.transaction.mockImplementation(async (work: (m: typeof manager) => unknown) => work(manager));
    manager.create.mockImplementation((_entity: unknown, value: unknown) => value);
    manager.save.mockImplementation(async (value: unknown) => value);
    expensesService.getSpendingForPeriod.mockResolvedValue({ total: 60000, byCategory: new Map() });
    service = new BudgetCarryOverService(budgetRepository as any, budgetService as any, expensesService as any);
  });

  describe('getOffer', () => {
    it("offers last month's unused budget when the switch was on and nothing has been answered", async () => {
      budgetRepository.findOne.mockResolvedValue(november());

      await expect(service.getOffer(user, now)).resolves.toEqual({
        available: true, currency: 'XAF', year: 2026, month: 11, totalBudget: 100000, spent: 60000, amount: 40000,
      });
      expect(budgetRepository.findOne).toHaveBeenCalledWith({ where: { userId: user.id, currency: 'XAF', year: 2026, month: 11 } });
      expect(expensesService.getSpendingForPeriod).toHaveBeenCalledWith(user, expect.any(Date), expect.any(Date), 'XAF');
    });

    it('looks at December of the year before in January', async () => {
      budgetRepository.findOne.mockResolvedValue(null);

      await service.getOffer(user, new Date('2027-01-02T10:00:00Z'));

      expect(budgetRepository.findOne).toHaveBeenCalledWith({ where: { userId: user.id, currency: 'XAF', year: 2026, month: 12 } });
    });

    it.each([
      ['there was no budget', null],
      ['the switch was off', november({ carryOverEnabled: false })],
      ['it was already answered', november({ carryOverResolvedAt: new Date() })],
      ['no total budget was set', november({ totalBudget: '0.00' })],
    ])('offers nothing when %s', async (_name, budget) => {
      budgetRepository.findOne.mockResolvedValue(budget);

      await expect(service.getOffer(user, now)).resolves.toEqual(expect.objectContaining({ available: false, amount: 0 }));
    });

    it('offers nothing when the whole budget was spent or exceeded', async () => {
      budgetRepository.findOne.mockResolvedValue(november());
      expensesService.getSpendingForPeriod.mockResolvedValue({ total: 130000, byCategory: new Map() });

      await expect(service.getOffer(user, now)).resolves.toEqual(expect.objectContaining({ available: false, amount: 0 }));
    });
  });

  describe('moveToSavings', () => {
    it('adds the unused amount to savings on the last day of the month and closes the offer', async () => {
      const budget = november();
      manager.findOne.mockResolvedValue(budget);

      await expect(service.moveToSavings(user, now)).resolves.toEqual({ amount: 40000, currency: 'XAF' });

      expect(manager.findOne).toHaveBeenCalledWith(Budget, expect.objectContaining({ lock: { mode: 'pessimistic_write' } }));
      expect(manager.create).toHaveBeenCalledWith(
        DailySavings,
        expect.objectContaining({
          userId: user.id, goalId: null, date: '2026-11-30', amount: '40000.00', currency: 'XAF',
          note: 'Unused budget from November 2026',
        }),
      );
      expect(budget.carryOverResolvedAt).toBeInstanceOf(Date);
      expect(budget.carryOverMovedAmount).toBe('40000.00');
      expect(manager.save).toHaveBeenCalledWith(budget);
    });

    it('refuses to move money twice', async () => {
      manager.findOne.mockResolvedValue(november({ carryOverResolvedAt: new Date() }));

      await expect(service.moveToSavings(user, now)).rejects.toBeInstanceOf(BadRequestException);
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('refuses when there is nothing to move', async () => {
      manager.findOne.mockResolvedValue(null);

      await expect(service.moveToSavings(user, now)).rejects.toBeInstanceOf(BadRequestException);
      expect(manager.save).not.toHaveBeenCalled();
    });
  });

  describe('dismiss', () => {
    it('closes the offer without moving anything', async () => {
      const budget = november();
      budgetRepository.findOne.mockResolvedValue(budget);

      await service.dismiss(user, now);

      expect(budget.carryOverResolvedAt).toBeInstanceOf(Date);
      expect(budget.carryOverMovedAmount).toBeUndefined();
      expect(budgetRepository.save).toHaveBeenCalledWith(budget);
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('does nothing when there is no budget or it was already answered', async () => {
      budgetRepository.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(november({ carryOverResolvedAt: new Date() }));

      await service.dismiss(user, now);
      await service.dismiss(user, now);

      expect(budgetRepository.save).not.toHaveBeenCalled();
    });
  });
});
