import { StreakService } from './streak.service';

describe('StreakService', () => {
  const user = { id: 'user-id', createdAt: new Date('2026-11-01T09:00:00Z') } as any;
  // Friday 25 December 2026, 22:30 in Douala (UTC+1).
  const now = new Date('2026-12-25T21:30:00Z');
  const plansRepository = { findOne: jest.fn(), save: jest.fn(), create: jest.fn(), update: jest.fn() };
  const entryQuery: any = {};
  const entriesRepository = { createQueryBuilder: jest.fn() };
  const goalsRepository = { find: jest.fn() };
  const userPreferencesService = { getForUser: jest.fn() };
  let service: StreakService;

  const savedOn = (...dates: string[]) => entryQuery.getRawMany.mockResolvedValue(dates.map((date) => ({ date })));

  beforeEach(() => {
    jest.resetAllMocks();
    ['select', 'where', 'andWhere'].forEach((name) => (entryQuery[name] = jest.fn(() => entryQuery)));
    entryQuery.getRawMany = jest.fn().mockResolvedValue([]);
    entriesRepository.createQueryBuilder.mockReturnValue(entryQuery);
    goalsRepository.find.mockResolvedValue([]);
    userPreferencesService.getForUser.mockResolvedValue({ preferredCurrency: 'eur' });
    plansRepository.findOne.mockResolvedValue(null);
    plansRepository.create.mockImplementation((value) => value);
    plansRepository.save.mockImplementation(async (value) => ({ id: 'plan-id', ...value }));
    service = new StreakService(
      plansRepository as any,
      entriesRepository as any,
      goalsRepository as any,
      userPreferencesService as any,
    );
  });

  it('defaults to a weekly plan with no target, in the preferred currency', async () => {
    const summary = await service.getSummaryForUser(user, now, 'Africa/Douala');

    expect(summary).toEqual(
      expect.objectContaining({
        frequency: 'weekly',
        targetAmount: 0,
        currency: 'EUR',
        currentStreak: 0,
        longestStreak: 0,
        freezesAvailable: 0,
        savedThisPeriod: false,
        atRisk: false,
        nextMilestone: 2,
        // Sunday 27 Dec, 23:59:59.999 in Douala.
        periodEndsAt: '2026-12-27T22:59:59.999Z',
      }),
    );
    expect(summary.history).toHaveLength(8);
    expect(summary.badges).toHaveLength(7);
    // Nothing earned, so nothing is written.
    expect(plansRepository.update).not.toHaveBeenCalled();
    expect(plansRepository.save).not.toHaveBeenCalled();
  });

  it('reads only this user\'s savings up to their local today', async () => {
    await service.getSummaryForUser(user, now, 'Africa/Douala');

    expect(entryQuery.where).toHaveBeenCalledWith('entry.userId = :userId', { userId: 'user-id' });
    expect(entryQuery.andWhere).toHaveBeenCalledWith('entry.date <= :today', { today: '2026-12-25' });
  });

  it('flags a daily streak at risk when today is not saved yet', async () => {
    plansRepository.findOne.mockResolvedValue({ id: 'plan-id', streakFrequency: 'daily', streakTargetAmount: '500.00', streakBadges: null });
    savedOn('2026-12-23', '2026-12-24');

    const summary = await service.getSummaryForUser(user, now, 'Africa/Douala');

    expect(summary).toEqual(
      expect.objectContaining({
        frequency: 'daily',
        targetAmount: 500,
        currentStreak: 2,
        savedThisPeriod: false,
        atRisk: true,
        nextMilestone: 3,
        periodEndsAt: '2026-12-25T22:59:59.999Z',
      }),
    );
  });

  it('remembers newly earned badges on the plan row without touching other columns', async () => {
    plansRepository.findOne.mockResolvedValue({ id: 'plan-id', streakFrequency: 'weekly', streakTargetAmount: '0.00', streakBadges: { planner: 'x' } });
    savedOn('2026-12-25');

    const summary = await service.getSummaryForUser(user, now, 'Africa/Douala');

    expect(plansRepository.update).toHaveBeenCalledWith(
      { id: 'plan-id' },
      { streakBadges: { planner: 'x', 'first-step': now.toISOString() } },
    );
    expect(summary.badges.find((badge) => badge.id === 'first-step')?.unlockedAt).toBe(now.toISOString());
  });

  it('creates the plan row to remember a badge when the user has none yet', async () => {
    savedOn('2026-12-25');

    await service.getSummaryForUser(user, now, 'Africa/Douala');

    expect(plansRepository.save).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-id' }));
    expect(plansRepository.update).toHaveBeenCalledWith({ id: 'plan-id' }, { streakBadges: { 'first-step': now.toISOString() } });
  });

  it('starts a new streak today when the rhythm changes', async () => {
    plansRepository.findOne.mockResolvedValue({ id: 'plan-id', streakFrequency: null, streakTargetAmount: '0.00', streakBadges: null });

    const summary = await service.savePlanForUser(user, { frequency: 'daily', targetAmount: '1000.00' }, now, 'Africa/Douala');

    expect(plansRepository.update).toHaveBeenCalledWith(
      { id: 'plan-id' },
      { streakFrequency: 'daily', streakTargetAmount: '1000.00', streakStartedOn: '2026-12-25' },
    );
    expect(summary).toEqual(expect.objectContaining({ frequency: 'daily', targetAmount: 1000 }));
  });

  it('keeps the streak going when only the target changes (weekly is the default rhythm)', async () => {
    plansRepository.findOne.mockResolvedValue({ id: 'plan-id', streakFrequency: null, streakTargetAmount: '0.00', streakBadges: null });

    await service.savePlanForUser(user, { frequency: 'weekly', targetAmount: '2000.00' }, now, 'Africa/Douala');

    expect(plansRepository.update).toHaveBeenCalledWith({ id: 'plan-id' }, { streakFrequency: 'weekly', streakTargetAmount: '2000.00' });
  });
});
