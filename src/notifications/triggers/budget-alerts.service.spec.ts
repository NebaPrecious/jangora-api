import { NotificationType } from '../notification-types';
import { BudgetAlertsService } from './budget-alerts.service';

describe('BudgetAlertsService', () => {
  const user = { id: 'user-id' } as any;
  const budgetService = { getEvaluationForUser: jest.fn(), getBudgetCurrenciesForUser: jest.fn() };
  const notificationsService = { notify: jest.fn() };
  const userPreferencesService = { getLanguageForUser: jest.fn() };
  let service: BudgetAlertsService;

  const evaluation = (overrides: Record<string, unknown> = {}) => ({
    month: 12,
    year: 2026,
    currency: 'XAF',
    totalBudget: 100000,
    totalSpent: 0,
    percentUsed: 0,
    categories: [],
    ...overrides,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    userPreferencesService.getLanguageForUser.mockResolvedValue('en');
    budgetService.getBudgetCurrenciesForUser.mockResolvedValue({ preferredCurrency: 'XAF', currencies: ['XAF'] });
    service = new BudgetAlertsService(budgetService as any, notificationsService as any, userPreferencesService as any);
  });

  it('says nothing below 70%', async () => {
    budgetService.getEvaluationForUser.mockResolvedValue(evaluation({ totalSpent: 69000, percentUsed: 69 }));

    await service.check(user, 'Africa/Douala');

    expect(notificationsService.notify).not.toHaveBeenCalled();
  });

  it.each([
    [70, 70000, NotificationType.BUDGET_WARNING, '70% of your budget used'],
    [89.9, 89900, NotificationType.BUDGET_WARNING, '70% of your budget used'],
    [90, 90000, NotificationType.BUDGET_WARNING, "You're close to your budget"],
    [99.9, 99900, NotificationType.BUDGET_WARNING, "You're close to your budget"],
    [100, 100000, NotificationType.BUDGET_EXCEEDED, "You're over your budget"],
    [140, 140000, NotificationType.BUDGET_EXCEEDED, "You're over your budget"],
  ])('at %s%% sends the right alert for the total budget', async (percentUsed, spent, type, title) => {
    budgetService.getEvaluationForUser.mockResolvedValue(evaluation({ totalSpent: spent, percentUsed }));

    await service.check(user, 'Africa/Douala');

    expect(notificationsService.notify).toHaveBeenCalledTimes(1);
    expect(notificationsService.notify).toHaveBeenCalledWith(user, expect.objectContaining({ type, title, route: '/budget' }));
  });

  it('sends only the highest threshold crossed, keyed by month, so each is sent once', async () => {
    budgetService.getEvaluationForUser.mockResolvedValue(evaluation({ totalSpent: 95000, percentUsed: 95 }));

    await service.check(user, 'UTC');

    expect(notificationsService.notify).toHaveBeenCalledWith(
      user,
      expect.objectContaining({ dedupeKey: 'budget:2026-12:XAF:total:90' }),
    );
  });

  it('puts the amounts in the message', async () => {
    budgetService.getEvaluationForUser.mockResolvedValue(evaluation({ totalSpent: 120000, percentUsed: 120 }));

    await service.check(user, 'UTC');

    expect(notificationsService.notify).toHaveBeenCalledWith(
      user,
      expect.objectContaining({
        body: "You've spent 120,000 XAF of your 100,000 XAF monthly budget, which is 20,000 XAF over.",
      }),
    );
  });

  it('checks each category budget on its own', async () => {
    budgetService.getEvaluationForUser.mockResolvedValue(
      evaluation({
        totalBudget: 0,
        categories: [
          { category: 'Food', budget: 20000, spent: 18500, percentUsed: 92.5 },
          { category: 'Transport', budget: 10000, spent: 1000, percentUsed: 10 },
          { category: 'Bills', budget: 5000, spent: 5200, percentUsed: 104 },
        ],
      }),
    );

    await service.check(user, 'UTC');

    expect(notificationsService.notify).toHaveBeenCalledTimes(2);
    expect(notificationsService.notify).toHaveBeenCalledWith(
      user,
      expect.objectContaining({
        type: NotificationType.BUDGET_WARNING,
        title: "You're close to your Food budget",
        dedupeKey: 'budget:2026-12:XAF:category-Food:90',
      }),
    );
    expect(notificationsService.notify).toHaveBeenCalledWith(
      user,
      expect.objectContaining({
        type: NotificationType.BUDGET_EXCEEDED,
        title: "You're over your Bills budget",
        dedupeKey: 'budget:2026-12:XAF:category-Bills:100',
      }),
    );
  });

  it('does not check a total budget that was never set', async () => {
    budgetService.getEvaluationForUser.mockResolvedValue(evaluation({ totalBudget: 0, totalSpent: 5000, percentUsed: 0 }));

    await service.check(user, 'UTC');

    expect(notificationsService.notify).not.toHaveBeenCalled();
  });

  it("evaluates the budget for the user's own time zone", async () => {
    budgetService.getEvaluationForUser.mockResolvedValue(evaluation());
    const now = new Date('2026-12-01T00:30:00Z');

    await service.check(user, 'America/New_York', now);

    expect(budgetService.getEvaluationForUser).toHaveBeenCalledWith(user, now, 'America/New_York', 'XAF');
  });

  it('checks every currency the user budgets in, keeping their alerts apart', async () => {
    budgetService.getBudgetCurrenciesForUser.mockResolvedValue({ preferredCurrency: 'XAF', currencies: ['XAF', 'EUR'] });
    budgetService.getEvaluationForUser.mockImplementation(async (_user: unknown, _now: Date, _tz: string, currency: string) =>
      currency === 'EUR'
        ? evaluation({ currency: 'EUR', totalBudget: 200, totalSpent: 210, percentUsed: 105 })
        : evaluation({ totalSpent: 10000, percentUsed: 10 }),
    );

    await service.check(user, 'UTC');

    expect(notificationsService.notify).toHaveBeenCalledTimes(1);
    expect(notificationsService.notify).toHaveBeenCalledWith(
      user,
      expect.objectContaining({
        type: NotificationType.BUDGET_EXCEEDED,
        dedupeKey: 'budget:2026-12:EUR:total:100',
      }),
    );
  });

  it("writes the alert in the user's language", async () => {
    userPreferencesService.getLanguageForUser.mockResolvedValue('fr');
    budgetService.getEvaluationForUser.mockResolvedValue(
      evaluation({
        totalBudget: 0,
        categories: [{ category: 'Food', budget: 20000, spent: 18500, percentUsed: 92.5 }],
      }),
    );

    await service.check(user, 'UTC');

    expect(notificationsService.notify).toHaveBeenCalledWith(
      user,
      expect.objectContaining({
        title: 'Vous approchez de votre budget Alimentation',
        route: '/budget',
        dedupeKey: 'budget:2026-12:XAF:category-Food:90',
      }),
    );
  });
});
