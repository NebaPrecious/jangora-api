import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { Expense } from '../expenses/entities/expense.entity';
import { DailySavings } from '../savings/entities/daily-savings.entity';
import { SavingsGoal } from '../savings/entities/savings-goal.entity';
import { UserPreferencesService } from '../user-preferences/user-preferences.service';
import { AnalyticsService } from './analytics.service';

/** Query builder whose finishing calls hand out the next queued result, in the order the builders are made. */
function repositoryWith(results: unknown[]) {
  const queries: { select: string[]; params: Record<string, unknown>[] }[] = [];

  return {
    queries,
    createQueryBuilder: jest.fn(() => {
      const query = { select: [] as string[], params: [] as Record<string, unknown>[] };
      queries.push(query);
      const result = results.shift();
      const qb: any = {};
      ['select', 'addSelect', 'where', 'andWhere', 'groupBy', 'orderBy'].forEach((name) => {
        qb[name] = jest.fn((first: unknown, second?: unknown) => {
          if (name === 'select' || name === 'addSelect') query.select.push(String(first));
          if (second && typeof second === 'object') query.params.push(second as Record<string, unknown>);
          return qb;
        });
      });
      qb.getRawOne = jest.fn(async () => result);
      qb.getRawMany = jest.fn(async () => result);
      qb.getMany = jest.fn(async () => result);
      return qb;
    }),
  };
}

describe('AnalyticsService', () => {
  const user = { id: 'user-id' } as any;
  const now = new Date('2026-12-08T12:00:00.000Z');

  async function build(options: {
    expenses?: unknown[];
    goals?: unknown[];
    entries?: unknown[];
    preferredCurrency?: string;
  }) {
    const expenses = repositoryWith(options.expenses ?? []);
    const goals = repositoryWith(options.goals ?? []);
    const entries = repositoryWith(options.entries ?? []);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AnalyticsService,
        { provide: getRepositoryToken(Expense), useValue: expenses },
        { provide: getRepositoryToken(SavingsGoal), useValue: goals },
        { provide: getRepositoryToken(DailySavings), useValue: entries },
        {
          provide: UserPreferencesService,
          useValue: { getForUser: jest.fn().mockResolvedValue({ preferredCurrency: options.preferredCurrency ?? 'XAF' }) },
        },
      ],
    }).compile();

    return { service: module.get(AnalyticsService), expenses, goals, entries };
  }

  describe('getExpenseAnalytics', () => {
    // Query order: current, previous, categories, trend, other currencies.
    const month = (overrides: Record<string, unknown> = {}) => ({
      expenses: [
        { total: '30000.00', count: '4' },
        { total: '20000.00' },
        [
          { category: 'Food', total: '18000.00' },
          { category: 'Transport', total: '12000.00' },
        ],
        [
          { bucket: '2026-11-01', total: '20000.00' },
          { bucket: '2026-12-01', total: '30000.00' },
        ],
        [{ currency: 'USD' }],
      ],
      ...overrides,
    });

    it('totals the period, compares it with the one before, and ranks the categories', async () => {
      const { service } = await build(month());

      const result = await service.getExpenseAnalytics(user, 'month', now, 'Africa/Douala');

      expect(result).toEqual(
        expect.objectContaining({
          currency: 'XAF',
          period: 'month',
          total: 30000,
          transactionCount: 4,
          previousTotal: 20000,
          change: 10000,
          changePercent: 50,
          otherCurrencies: ['USD'],
        }),
      );
      expect(result.categories).toEqual([
        { category: 'Food', total: 18000, percent: 60 },
        { category: 'Transport', total: 12000, percent: 40 },
      ]);
      expect(result.topCategory).toEqual({ category: 'Food', total: 18000, percent: 60 });
    });

    it('fills months with no spending with 0, oldest first, current last', async () => {
      const { service } = await build(month());

      const result = await service.getExpenseAnalytics(user, 'month', now, 'Africa/Douala');

      expect(result.trend).toEqual([
        { key: '2026-07-01', total: 0 },
        { key: '2026-08-01', total: 0 },
        { key: '2026-09-01', total: 0 },
        { key: '2026-10-01', total: 0 },
        { key: '2026-11-01', total: 20000 },
        { key: '2026-12-01', total: 30000 },
      ]);
    });

    it('gives no percentage change when the previous period had no spending', async () => {
      const { service } = await build({
        expenses: [{ total: '500.00', count: '1' }, { total: '0' }, [{ category: 'Food', total: '500.00' }], [], []],
      });

      const result = await service.getExpenseAnalytics(user, 'week', now, 'UTC');

      expect(result.previousTotal).toBe(0);
      expect(result.changePercent).toBeNull();
      expect(result.change).toBe(500);
      expect(result.trend).toHaveLength(8);
    });

    it('is empty and safe for someone with no expenses', async () => {
      const { service } = await build({ expenses: [{ total: '0', count: '0' }, { total: '0' }, [], [], []] });

      const result = await service.getExpenseAnalytics(user, 'day', now, 'UTC');

      expect(result.total).toBe(0);
      expect(result.categories).toEqual([]);
      expect(result.topCategory).toBeNull();
      expect(result.trend).toHaveLength(14);
      expect(result.trend.every((point) => point.total === 0)).toBe(true);
    });

    it('only counts the preferred currency', async () => {
      const { service, expenses } = await build({ ...month(), preferredCurrency: 'EUR' });

      const result = await service.getExpenseAnalytics(user, 'month', now, 'UTC');

      expect(result.currency).toBe('EUR');
      // All five queries are scoped by the preferred currency (the last one excludes it to list the others).
      const currencies = expenses.queries
        .flatMap((query) => query.params)
        .filter((params) => 'currency' in params)
        .map((params) => params['currency']);
      expect(currencies.length).toBeGreaterThanOrEqual(5);
      expect(new Set(currencies)).toEqual(new Set(['EUR']));
    });

    it('buckets in the user time zone and never lets a bad zone into the query', async () => {
      const { service, expenses } = await build(month());
      await service.getExpenseAnalytics(user, 'week', now, "Africa/Douala");
      const trendSelect = expenses.queries[3].select[0];
      expect(trendSelect).toContain("date_trunc('week'");
      expect(trendSelect).toContain("AT TIME ZONE 'Africa/Douala'");

      const hostile = await build(month());
      await hostile.service.getExpenseAnalytics(user, 'month', now, "UTC'; DROP TABLE expenses; --");
      expect(hostile.expenses.queries[3].select[0]).toContain("AT TIME ZONE 'UTC'");
      expect(hostile.expenses.queries[3].select[0]).not.toContain('DROP');
    });
  });

  describe('getSavingsAnalytics', () => {
    // Query order: goals (goals repo); entries repo: loose, before window, per month, other currencies.
    it('adds up what is saved, builds a 6 month running total and the goal completion rate', async () => {
      const { service } = await build({
        goals: [
          [
            { isCompleted: true, currentAmount: '50000.00' },
            { isCompleted: false, currentAmount: '10000.00' },
            { isCompleted: false, currentAmount: '0.00' },
            { isCompleted: true, currentAmount: '20000.00' },
          ],
        ],
        entries: [
          { total: '5000.00' },
          { total: '40000.00' },
          [
            { bucket: '2026-10-01', total: '10000.00' },
            { bucket: '2026-12-01', total: '2500.00' },
          ],
          [],
        ],
      });

      const result = await service.getSavingsAnalytics(user, now, 'Africa/Douala');

      expect(result.currency).toBe('XAF');
      expect(result.totalSaved).toBe(85000); // 80,000 inside goals + 5,000 saved without a goal
      expect(result.goals).toEqual({ total: 4, completed: 2, active: 2, completionRate: 50 });
      expect(result.series.map((point) => point.key)).toEqual([
        '2026-07-01',
        '2026-08-01',
        '2026-09-01',
        '2026-10-01',
        '2026-11-01',
        '2026-12-01',
      ]);
      expect(result.series.map((point) => point.saved)).toEqual([0, 0, 0, 10000, 0, 2500]);
      expect(result.series.map((point) => point.cumulative)).toEqual([40000, 40000, 40000, 50000, 50000, 52500]);
    });

    it('is zeros, not errors, for someone who has not saved yet', async () => {
      const { service } = await build({ goals: [[]], entries: [{ total: '0' }, { total: '0' }, [], []] });

      const result = await service.getSavingsAnalytics(user, now, 'UTC');

      expect(result.totalSaved).toBe(0);
      expect(result.goals).toEqual({ total: 0, completed: 0, active: 0, completionRate: 0 });
      expect(result.series).toHaveLength(6);
      expect(result.series.every((point) => point.saved === 0 && point.cumulative === 0)).toBe(true);
    });

    it('lists other currencies the user saves in without mixing them into the figures', async () => {
      const { service } = await build({
        goals: [[]],
        entries: [{ total: '0' }, { total: '0' }, [], [{ currency: 'USD' }, { currency: 'EUR' }]],
      });

      const result = await service.getSavingsAnalytics(user, now, 'UTC');

      expect(result.otherCurrencies).toEqual(['EUR', 'USD']);
    });
  });
});
