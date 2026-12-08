import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { ExpensesService } from '../expenses/expenses.service';
import { BudgetService } from './budget.service';
import { Budget } from './entities/budget.entity';

describe('BudgetService', () => {
  let service: BudgetService;
  const user = { id: 'user-id' } as any;
  const now = new Date('2026-07-15T00:00:00.000Z');
  const budgetRepository = createRepositoryMock();
  const expensesService = {
    getSummaryForUser: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BudgetService,
        { provide: getRepositoryToken(Budget), useValue: budgetRepository },
        { provide: ExpensesService, useValue: expensesService },
      ],
    }).compile();

    service = module.get<BudgetService>(BudgetService);
  });

  it('creates a default budget for a user with no budget yet this month', async () => {
    budgetRepository.findOne.mockResolvedValue(null);
    const created = { userId: user.id, month: 7, year: 2026, totalBudget: '0.00', currency: 'XAF', categoryBudgets: {} };
    budgetRepository.create.mockReturnValue(created);
    budgetRepository.save.mockResolvedValue(created);

    await expect(service.getCurrentBudgetForUser(user, now)).resolves.toEqual(created);

    expect(budgetRepository.findOne).toHaveBeenCalledWith({ where: { userId: user.id, month: 7, year: 2026 } });
    expect(budgetRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: user.id, month: 7, year: 2026, totalBudget: '0.00', currency: 'XAF', categoryBudgets: {} }),
    );
  });

  it("uses the user's own calendar month, not the UTC month, to find the current budget", async () => {
    const lateNovemberUtc = new Date('2026-11-30T23:30:00.000Z');
    budgetRepository.findOne.mockResolvedValue({ id: 'budget-id' });

    await service.getCurrentBudgetForUser(user, lateNovemberUtc);
    expect(budgetRepository.findOne).toHaveBeenLastCalledWith({ where: { userId: user.id, month: 11, year: 2026 } });

    // Already 1 December in Douala (UTC+1).
    await service.getCurrentBudgetForUser(user, lateNovemberUtc, 'Africa/Douala');
    expect(budgetRepository.findOne).toHaveBeenLastCalledWith({ where: { userId: user.id, month: 12, year: 2026 } });
  });

  it('passes the time zone on to the expense summary when evaluating the budget', async () => {
    budgetRepository.findOne.mockResolvedValue({
      month: 12, year: 2026, currency: 'XAF', totalBudget: '0.00', categoryBudgets: {},
    });
    expensesService.getSummaryForUser.mockResolvedValue({
      totalSpentThisMonth: 0, spendingByCategory: [], previousMonthTotal: 0, monthOverMonthChange: 0, transactionCountThisMonth: 0,
    });

    await service.getEvaluationForUser(user, now, 'Africa/Douala');

    expect(expensesService.getSummaryForUser).toHaveBeenCalledWith(user, now, 'Africa/Douala');
  });

  it('returns the existing budget for the current month without creating another one', async () => {
    const existing = { userId: user.id, month: 7, year: 2026, totalBudget: '500.00', currency: 'XAF', categoryBudgets: {} };
    budgetRepository.findOne.mockResolvedValue(existing);

    await expect(service.getCurrentBudgetForUser(user, now)).resolves.toEqual(existing);
    expect(budgetRepository.create).not.toHaveBeenCalled();
    expect(budgetRepository.save).not.toHaveBeenCalled();
  });

  it('upserts the current month budget with partial fields', async () => {
    const existing = { userId: user.id, month: 7, year: 2026, totalBudget: '0.00', currency: 'XAF', categoryBudgets: { Food: '50.00' } };
    budgetRepository.findOne.mockResolvedValue(existing);
    budgetRepository.save.mockImplementation(async (value) => value);

    await expect(
      service.upsertCurrentBudgetForUser(user, { totalBudget: '400.00', categoryBudgets: { Transport: '30.00' } }, now),
    ).resolves.toEqual(
      expect.objectContaining({
        totalBudget: '400.00',
        categoryBudgets: { Food: '50.00', Transport: '30.00' },
      }),
    );
  });

  it('evaluates spending against budget per category with correct status', async () => {
    budgetRepository.findOne.mockResolvedValue({
      userId: user.id,
      month: 7,
      year: 2026,
      totalBudget: '1000.00',
      currency: 'XAF',
      categoryBudgets: { Food: '100.00', Transport: '50.00', Bills: '0.00' },
    });
    expensesService.getSummaryForUser.mockResolvedValue({
      totalSpentThisMonth: 800,
      transactionCountThisMonth: 3,
      spendingByCategory: [
        { category: 'Food', total: 120 },
        { category: 'Transport', total: 40 },
      ],
      previousMonthTotal: 0,
      monthOverMonthChange: 800,
    });

    const evaluation = await service.getEvaluationForUser(user, now);

    expect(evaluation.totalBudget).toBe(1000);
    expect(evaluation.totalSpent).toBe(800);
    expect(evaluation.status).toBe('warning');
    expect(evaluation.categories).toHaveLength(2);

    const food = evaluation.categories.find((category) => category.category === 'Food');
    expect(food).toEqual(expect.objectContaining({ budget: 100, spent: 120, status: 'over' }));

    const transport = evaluation.categories.find((category) => category.category === 'Transport');
    expect(transport).toEqual(expect.objectContaining({ budget: 50, spent: 40, status: 'warning' }));

    expect(evaluation.suggestions.some((message) => message.includes('Food'))).toBe(true);
  });

  it('omits categories with no budget set from the evaluation', async () => {
    budgetRepository.findOne.mockResolvedValue({
      userId: user.id,
      month: 7,
      year: 2026,
      totalBudget: '0.00',
      currency: 'XAF',
      categoryBudgets: { Food: '0.00' },
    });
    expensesService.getSummaryForUser.mockResolvedValue({
      totalSpentThisMonth: 0,
      transactionCountThisMonth: 0,
      spendingByCategory: [],
      previousMonthTotal: 0,
      monthOverMonthChange: 0,
    });

    const evaluation = await service.getEvaluationForUser(user, now);

    expect(evaluation.categories).toHaveLength(0);
    expect(evaluation.status).toBe('on-track');
    expect(evaluation.suggestions).toHaveLength(0);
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
