import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';

import { ExpensesService } from '../expenses/expenses.service';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { BudgetService } from './budget.service';
import { Budget } from './entities/budget.entity';

describe('BudgetService', () => {
  let service: BudgetService;
  const user = { id: 'user-id' } as any;
  const now = new Date('2026-07-15T00:00:00.000Z');
  const budgetRepository = createRepositoryMock();
  const expensesService = { getSpendingForPeriod: jest.fn() };
  const userPreferencesService = { getForUser: jest.fn(), getLanguageForUser: jest.fn() };

  const spending = (total: number, byCategory: Record<string, number> = {}) => ({
    total,
    byCategory: new Map(Object.entries(byCategory)),
  });

  beforeEach(async () => {
    jest.resetAllMocks();
    userPreferencesService.getForUser.mockResolvedValue({ preferredCurrency: 'XAF' });
    userPreferencesService.getLanguageForUser.mockResolvedValue('en');

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BudgetService,
        { provide: getRepositoryToken(Budget), useValue: budgetRepository },
        { provide: ExpensesService, useValue: expensesService },
        { provide: UserPreferencesService, useValue: userPreferencesService },
      ],
    }).compile();

    service = module.get<BudgetService>(BudgetService);
  });

  describe('current budget', () => {
    it('creates a zero budget in the preferred currency when the user has never had one', async () => {
      budgetRepository.findOne.mockResolvedValue(null);
      budgetRepository.create.mockImplementation((value) => value);
      budgetRepository.save.mockImplementation(async (value) => value);

      await service.getCurrentBudgetForUser(user, now);

      expect(budgetRepository.findOne).toHaveBeenNthCalledWith(1, {
        where: { userId: user.id, month: 7, year: 2026, currency: 'XAF' },
      });
      expect(budgetRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ month: 7, year: 2026, totalBudget: '0.00', currency: 'XAF', categoryBudgets: {}, carryOverEnabled: false }),
      );
    });

    it("starts a new month from the latest earlier budget in the same currency", async () => {
      budgetRepository.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ totalBudget: '800.00', categoryBudgets: { Food: '200.00' }, carryOverEnabled: true });
      budgetRepository.create.mockImplementation((value) => value);
      budgetRepository.save.mockImplementation(async (value) => value);

      await service.getCurrentBudgetForUser(user, now);

      expect(budgetRepository.findOne).toHaveBeenNthCalledWith(2, {
        where: [
          { userId: user.id, currency: 'XAF', year: expect.anything() },
          { userId: user.id, currency: 'XAF', year: 2026, month: expect.anything() },
        ],
        order: { year: 'DESC', month: 'DESC' },
      });
      expect(budgetRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ totalBudget: '800.00', categoryBudgets: { Food: '200.00' }, carryOverEnabled: true }),
      );
    });

    it('returns the existing budget without creating another one', async () => {
      const existing = { month: 7, year: 2026, totalBudget: '500.00', currency: 'XAF', categoryBudgets: {} };
      budgetRepository.findOne.mockResolvedValue(existing);

      await expect(service.getCurrentBudgetForUser(user, now)).resolves.toEqual(existing);
      expect(budgetRepository.save).not.toHaveBeenCalled();
    });

    it("uses the user's own calendar month, not the UTC month", async () => {
      const lateNovemberUtc = new Date('2026-11-30T23:30:00.000Z');
      budgetRepository.findOne.mockResolvedValue({ id: 'budget-id' });

      await service.getCurrentBudgetForUser(user, lateNovemberUtc);
      expect(budgetRepository.findOne).toHaveBeenLastCalledWith({
        where: { userId: user.id, month: 11, year: 2026, currency: 'XAF' },
      });

      await service.getCurrentBudgetForUser(user, lateNovemberUtc, 'Africa/Douala');
      expect(budgetRepository.findOne).toHaveBeenLastCalledWith({
        where: { userId: user.id, month: 12, year: 2026, currency: 'XAF' },
      });
    });

    it('looks up the budget of the currency that was asked for', async () => {
      budgetRepository.findOne.mockResolvedValue({ id: 'budget-id' });

      await service.getCurrentBudgetForUser(user, now, 'UTC', 'EUR');

      expect(budgetRepository.findOne).toHaveBeenCalledWith({
        where: { userId: user.id, month: 7, year: 2026, currency: 'EUR' },
      });
    });

    it('returns the budget the other request created when two create it at once', async () => {
      const created = { id: 'created' };
      const conflict = Object.assign(new QueryFailedError('insert', [], new Error('duplicate')), { code: '23505' });
      budgetRepository.findOne
        .mockResolvedValueOnce(null) // current
        .mockResolvedValueOnce(null) // earlier
        .mockResolvedValueOnce(created); // after the conflict
      budgetRepository.create.mockImplementation((value) => value);
      budgetRepository.save.mockRejectedValue(conflict);

      await expect(service.getCurrentBudgetForUser(user, now)).resolves.toBe(created);
    });
  });

  describe('updating', () => {
    it('upserts the current budget with partial fields, replacing the category budgets wholesale', async () => {
      const existing = { month: 7, year: 2026, totalBudget: '0.00', currency: 'XAF', categoryBudgets: { 'Food & Drinks': '50.00' }, carryOverEnabled: false };
      budgetRepository.findOne.mockResolvedValue(existing);
      budgetRepository.save.mockImplementation(async (value) => value);

      await expect(
        service.upsertCurrentBudgetForUser(
          user,
          { totalBudget: '400.00', categoryBudgets: { Transportation: '30.00' }, carryOverEnabled: true },
          now,
        ),
      ).resolves.toEqual(
        expect.objectContaining({
          totalBudget: '400.00',
          // "Food & Drinks" was left out of the update, so it no longer has a budget.
          categoryBudgets: { Transportation: '30.00' },
          carryOverEnabled: true,
        }),
      );
    });

    it('updates the budget of the currency in the request, not the preferred one', async () => {
      budgetRepository.findOne.mockResolvedValue({ currency: 'EUR', categoryBudgets: {} });
      budgetRepository.save.mockImplementation(async (value) => value);

      await service.upsertCurrentBudgetForUser(user, { currency: 'EUR', totalBudget: '10.00' }, now);

      expect(budgetRepository.findOne).toHaveBeenCalledWith({
        where: expect.objectContaining({ currency: 'EUR' }),
      });
    });

    it('keeps the category budgets when the update does not include them', async () => {
      budgetRepository.findOne.mockResolvedValue({ currency: 'XAF', totalBudget: '0.00', categoryBudgets: { Church: '20.00' } });
      budgetRepository.save.mockImplementation(async (value) => value);

      await expect(service.upsertCurrentBudgetForUser(user, { totalBudget: '10.00' }, now)).resolves.toEqual(
        expect.objectContaining({ totalBudget: '10.00', categoryBudgets: { Church: '20.00' } }),
      );
    });
  });

  describe('evaluation', () => {
    it('counts only spending in the budget currency, over the user\'s month', async () => {
      budgetRepository.findOne.mockResolvedValue({
        month: 12, year: 2026, currency: 'EUR', totalBudget: '0.00', categoryBudgets: {}, carryOverEnabled: false,
      });
      expensesService.getSpendingForPeriod.mockResolvedValue(spending(0));

      await service.getEvaluationForUser(user, now, 'Africa/Douala', 'EUR');

      expect(expensesService.getSpendingForPeriod).toHaveBeenCalledWith(user, expect.any(Date), expect.any(Date), 'EUR');
    });

    it('evaluates spending against budget per category with correct status', async () => {
      budgetRepository.findOne.mockResolvedValue({
        month: 7,
        year: 2026,
        totalBudget: '1000.00',
        currency: 'XAF',
        categoryBudgets: { Food: '100.00', Transport: '50.00', Bills: '0.00' },
        carryOverEnabled: true,
      });
      expensesService.getSpendingForPeriod.mockResolvedValue(spending(800, { Food: 120, Transport: 40 }));

      const evaluation = await service.getEvaluationForUser(user, now);

      expect(evaluation.totalBudget).toBe(1000);
      expect(evaluation.totalSpent).toBe(800);
      expect(evaluation.status).toBe('warning');
      expect(evaluation.carryOverEnabled).toBe(true);
      expect(evaluation.categories).toHaveLength(2);
      expect(evaluation.categories.find((c) => c.category === 'Food')).toEqual(
        expect.objectContaining({ budget: 100, spent: 120, status: 'over' }),
      );
      expect(evaluation.categories.find((c) => c.category === 'Transport')).toEqual(
        expect.objectContaining({ budget: 50, spent: 40, status: 'warning' }),
      );
      expect(evaluation.suggestions.some((message) => message.includes('Food'))).toBe(true);
    });

    it("writes the suggestions in the user's language", async () => {
      userPreferencesService.getLanguageForUser.mockResolvedValue('fr');
      budgetRepository.findOne.mockResolvedValue({
        month: 7, year: 2026, totalBudget: '1000.00', currency: 'XAF', categoryBudgets: { 'Food & Drinks': '100.00' }, carryOverEnabled: false,
      });
      expensesService.getSpendingForPeriod.mockResolvedValue(spending(120, { 'Food & Drinks': 120 }));

      const evaluation = await service.getEvaluationForUser(user, now);

      expect(evaluation.suggestions).toContain(
        'Vous avez dépassé votre budget Alimentation et boissons de 20 %. Pensez à réduire vos dépenses dans cette catégorie.',
      );
    });

    it('omits categories with no budget set', async () => {
      budgetRepository.findOne.mockResolvedValue({
        month: 7, year: 2026, totalBudget: '0.00', currency: 'XAF', categoryBudgets: { Food: '0.00' }, carryOverEnabled: false,
      });
      expensesService.getSpendingForPeriod.mockResolvedValue(spending(0));

      const evaluation = await service.getEvaluationForUser(user, now);

      expect(evaluation.categories).toHaveLength(0);
      expect(evaluation.status).toBe('on-track');
      expect(evaluation.suggestions).toHaveLength(0);
    });
  });

  describe('currencies', () => {
    it('lists the preferred currency first, then other currencies with amounts this or last month', async () => {
      budgetRepository.find.mockResolvedValue([
        { currency: 'USD', totalBudget: '10.00', categoryBudgets: {} },
        { currency: 'EUR', totalBudget: '0.00', categoryBudgets: { Food: '5.00' } },
        { currency: 'GBP', totalBudget: '0.00', categoryBudgets: {} }, // no amounts: not listed
        { currency: 'XAF', totalBudget: '100.00', categoryBudgets: {} },
      ]);

      await expect(service.getBudgetCurrenciesForUser(user, now)).resolves.toEqual({
        preferredCurrency: 'XAF',
        currencies: ['XAF', 'EUR', 'USD'],
      });
    });

    it('always offers the preferred currency, even with no budgets', async () => {
      budgetRepository.find.mockResolvedValue([]);

      await expect(service.getBudgetCurrenciesForUser(user, now)).resolves.toEqual({
        preferredCurrency: 'XAF',
        currencies: ['XAF'],
      });
    });
  });
});

function createRepositoryMock() {
  return {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    delete: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
}
