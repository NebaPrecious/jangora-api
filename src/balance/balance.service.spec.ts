import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { Expense } from '../expenses/entities/expense.entity';
import { Income } from '../income/entities/income.entity';
import { DailySavings } from '../savings/entities/daily-savings.entity';
import { SavingsGoal } from '../savings/entities/savings-goal.entity';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { BalanceService } from './balance.service';

/** Query-builder mock that returns the next queued result set from getRawMany(). */
function queryBuilderFactory(results: Array<Array<{ currency: string; total: string }>>) {
  return () => {
    const qb: any = {};
    ['select', 'addSelect', 'andWhere', 'groupBy'].forEach((name) => (qb[name] = jest.fn(() => qb)));
    qb.getRawMany = jest.fn(async () => results.shift() ?? []);
    return qb;
  };
}

describe('BalanceService', () => {
  async function build(rows: {
    income: any[];
    expenses: any[];
    goals: any[];
    loose: any[];
    incomeMonth: any[];
    expensesMonth: any[];
  }, preferredCurrency = 'XAF') {
    // Promise.all creates the builders in this order: income, expenses, goals, loose savings,
    // income this month, expenses this month.
    const incomeQueue = [rows.income, rows.incomeMonth];
    const expenseQueue = [rows.expenses, rows.expensesMonth];

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BalanceService,
        { provide: getRepositoryToken(Income), useValue: { createQueryBuilder: queryBuilderFactory(incomeQueue) } },
        { provide: getRepositoryToken(Expense), useValue: { createQueryBuilder: queryBuilderFactory(expenseQueue) } },
        { provide: getRepositoryToken(SavingsGoal), useValue: { createQueryBuilder: queryBuilderFactory([rows.goals]) } },
        { provide: getRepositoryToken(DailySavings), useValue: { createQueryBuilder: queryBuilderFactory([rows.loose]) } },
        { provide: UserPreferencesService, useValue: { getForUser: jest.fn().mockResolvedValue({ preferredCurrency }) } },
      ],
    }).compile();

    return module.get(BalanceService);
  }

  it('computes available money as income minus expenses minus savings, per currency', async () => {
    const service = await build({
      income: [{ currency: 'XAF', total: '200000' }, { currency: 'USD', total: '50' }],
      expenses: [{ currency: 'XAF', total: '45000.50' }],
      goals: [{ currency: 'XAF', total: '30000' }],
      loose: [{ currency: 'XAF', total: '5000' }],
      incomeMonth: [{ currency: 'XAF', total: '100000' }],
      expensesMonth: [{ currency: 'XAF', total: '20000' }],
    });

    const result = await service.getOverviewForUser({ id: 'user-id' } as any);

    expect(result.preferredCurrency).toBe('XAF');
    expect(result.balances[0]).toEqual({
      currency: 'XAF',
      income: 200000,
      expenses: 45000.5,
      savings: 35000,
      available: 119999.5,
      incomeThisMonth: 100000,
      expensesThisMonth: 20000,
    });
    expect(result.balances[1]).toEqual(expect.objectContaining({ currency: 'USD', available: 50 }));
  });

  it("counts 'this month' from the start of the user's own month", async () => {
    const monthStarts: Date[] = [];
    const recordingBuilder = () => {
      const qb: any = {};
      ['select', 'addSelect', 'groupBy'].forEach((name) => (qb[name] = jest.fn(() => qb)));
      qb.andWhere = jest.fn((condition: string, params?: { from?: Date }) => {
        if (params?.from) monthStarts.push(params.from);
        return qb;
      });
      qb.getRawMany = jest.fn(async () => []);
      return qb;
    };
    const repository = { createQueryBuilder: recordingBuilder };
    const module = await Test.createTestingModule({
      providers: [
        BalanceService,
        { provide: getRepositoryToken(Income), useValue: repository },
        { provide: getRepositoryToken(Expense), useValue: repository },
        { provide: getRepositoryToken(SavingsGoal), useValue: repository },
        { provide: getRepositoryToken(DailySavings), useValue: repository },
        { provide: UserPreferencesService, useValue: { getForUser: jest.fn().mockResolvedValue({ preferredCurrency: 'XAF' }) } },
      ],
    }).compile();

    // 23:30 UTC on 30 Nov is already December in Douala (UTC+1).
    await module
      .get(BalanceService)
      .getOverviewForUser({ id: 'user-id' } as any, new Date('2026-11-30T23:30:00.000Z'), 'Africa/Douala');

    expect(monthStarts.map((date) => date.toISOString())).toEqual([
      '2026-11-30T23:00:00.000Z',
      '2026-11-30T23:00:00.000Z',
    ]);
  });

  it('always lists the preferred currency first, even with no entries in it', async () => {
    const service = await build(
      { income: [{ currency: 'XAF', total: '10' }], expenses: [], goals: [], loose: [], incomeMonth: [], expensesMonth: [] },
      'eur',
    );

    const result = await service.getOverviewForUser({ id: 'user-id' } as any);

    expect(result.balances.map((row) => row.currency)).toEqual(['EUR', 'XAF']);
    expect(result.balances[0].available).toBe(0);
  });
});
