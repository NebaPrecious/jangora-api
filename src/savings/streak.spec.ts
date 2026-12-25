import {
  computeStreak,
  evaluateBadges,
  nextMilestoneFor,
  periodLabel,
  periodStartOf,
  shiftPeriod,
  StreakInput,
  toDateKey,
} from './streak';

/** `count` consecutive dates ending on `last` (inclusive). */
const days = (last: string, count: number): string[] => {
  const [year, month, day] = last.split('-').map(Number);
  return Array.from({ length: count }, (_, index) => toDateKey(year, month, day - index));
};

const input = (overrides: Partial<StreakInput>): StreakInput => ({
  frequency: 'daily',
  today: '2026-12-25',
  savedDates: [],
  trackingStart: '2026-01-01',
  planStart: null,
  ...overrides,
});

describe('streak periods', () => {
  it('starts weeks on Monday and months on the 1st', () => {
    expect(periodStartOf('2026-12-03', 'weekly')).toBe('2026-11-30'); // Thursday -> Monday
    expect(periodStartOf('2026-12-06', 'weekly')).toBe('2026-11-30'); // Sunday belongs to the week before
    expect(periodStartOf('2026-12-07', 'weekly')).toBe('2026-12-07');
    expect(periodStartOf('2026-12-25', 'monthly')).toBe('2026-12-01');
    expect(periodStartOf('2026-12-25', 'daily')).toBe('2026-12-25');
  });

  it('moves across month and year ends', () => {
    expect(shiftPeriod('2026-12-28', 'weekly', 1)).toBe('2027-01-04');
    expect(shiftPeriod('2026-12-01', 'monthly', 1)).toBe('2027-01-01');
    expect(shiftPeriod('2026-03-01', 'daily', -1)).toBe('2026-02-28');
  });

  it('labels days and weeks as DD/MM and months by name', () => {
    expect(periodLabel('2026-10-12', 'weekly')).toBe('12/10');
    expect(periodLabel('2026-11-01', 'monthly')).toBe('Nov');
  });

  it('finds the next milestone for the rhythm', () => {
    expect(nextMilestoneFor('weekly', 2)).toBe(4);
    expect(nextMilestoneFor('daily', 0)).toBe(3);
    expect(nextMilestoneFor('monthly', 24)).toBeNull();
  });
});

describe('computeStreak', () => {
  it('matches the weekly example from the app (two saved weeks, this week still open)', () => {
    const result = computeStreak(
      input({
        frequency: 'weekly',
        today: '2026-12-03',
        trackingStart: '2026-10-01',
        savedDates: ['2026-11-17', '2026-11-18', '2026-11-29'],
      }),
    );

    expect(result).toEqual(
      expect.objectContaining({
        currentStreak: 2,
        longestStreak: 2,
        freezesAvailable: 0,
        savedThisPeriod: false,
        currentPeriodStart: '2026-11-30',
        nextPeriodStart: '2026-12-07',
      }),
    );
    expect(result.history).toEqual([
      { key: '2026-10-12', label: '12/10', status: 'missed' },
      { key: '2026-10-19', label: '19/10', status: 'missed' },
      { key: '2026-10-26', label: '26/10', status: 'missed' },
      { key: '2026-11-02', label: '02/11', status: 'missed' },
      { key: '2026-11-09', label: '09/11', status: 'missed' },
      { key: '2026-11-16', label: '16/11', status: 'saved' },
      { key: '2026-11-23', label: '23/11', status: 'saved' },
      { key: '2026-11-30', label: '30/11', status: 'current' },
    ]);
  });

  it('counts the current period once something is saved in it', () => {
    const result = computeStreak(input({ savedDates: ['2026-12-24', '2026-12-25', '2026-12-25'] }));

    expect(result).toEqual(expect.objectContaining({ currentStreak: 2, savedThisPeriod: true }));
    expect(result.history[7]).toEqual({ key: '2026-12-25', label: '25/12', status: 'saved' });
  });

  it('keeps yesterday\'s streak alive while today is still open', () => {
    expect(computeStreak(input({ savedDates: days('2026-12-24', 4) })).currentStreak).toBe(4);
  });

  it('resets after a missed period when there is no freeze', () => {
    const result = computeStreak(input({ savedDates: [...days('2026-12-22', 5), '2026-12-25'] }));

    expect(result.currentStreak).toBe(1);
    expect(result.longestStreak).toBe(5);
    expect(result.history.map((period) => period.status).slice(-4)).toEqual(['saved', 'missed', 'missed', 'saved']);
  });

  it('earns a freeze at 7 in a row and spends it on the next missed period', () => {
    // Saved 15-21 Dec (7 days), missed 22 Dec, saved 23-25 Dec.
    const result = computeStreak(input({ savedDates: [...days('2026-12-21', 7), ...days('2026-12-25', 3)] }));

    expect(result).toEqual(
      expect.objectContaining({ currentStreak: 10, longestStreak: 10, freezesAvailable: 0, freezeUsed: true }),
    );
    expect(result.history.find((period) => period.key === '2026-12-22')?.status).toBe('frozen');
  });

  it('holds at most 2 freezes', () => {
    expect(computeStreak(input({ savedDates: days('2026-12-25', 21) })).freezesAvailable).toBe(2);
    expect(computeStreak(input({ savedDates: days('2026-12-25', 14) })).freezesAvailable).toBe(2);
    expect(computeStreak(input({ savedDates: days('2026-12-25', 13) })).freezesAvailable).toBe(1);
  });

  it('covers two missed periods with two freezes, but a third miss ends the streak', () => {
    // Saved 7-20 Dec (two freezes), missed 21 and 22 Dec, saved 23 and 24 Dec.
    const twoMissed = computeStreak(input({ savedDates: [...days('2026-12-20', 14), '2026-12-23', '2026-12-24'] }));
    expect(twoMissed.currentStreak).toBe(16);
    expect(twoMissed.freezesAvailable).toBe(0);

    // Saved 6-19 Dec, missed 20, 21 and 22 Dec.
    const threeMissed = computeStreak(input({ savedDates: [...days('2026-12-19', 14), '2026-12-23', '2026-12-24'] }));
    expect(threeMissed.currentStreak).toBe(2);
    expect(threeMissed.longestStreak).toBe(14);
  });

  it('ends the streak once the freeze is used up', () => {
    // Saved 4-10 Dec: the freeze covers 11 Dec, the streak ends on 12 Dec.
    const result = computeStreak(input({ savedDates: days('2026-12-10', 7) }));

    expect(result.currentStreak).toBe(0);
    expect(result.freezesAvailable).toBe(0);
    expect(result.longestStreak).toBe(7);
  });

  it('shows periods before the account existed as pending', () => {
    const result = computeStreak(input({ trackingStart: '2026-12-22' }));

    expect(result.history.map((period) => period.status)).toEqual([
      'pending', 'pending', 'pending', 'pending', 'missed', 'missed', 'missed', 'current',
    ]);
  });

  it('restarts the streak when the rhythm was switched, keeping the best streak', () => {
    const result = computeStreak(input({ savedDates: days('2026-12-25', 10), planStart: '2026-12-25' }));

    // 16-24 Dec made a 9-day streak before the switch; the new one starts today.
    expect(result).toEqual(expect.objectContaining({ currentStreak: 1, longestStreak: 9, freezesAvailable: 0 }));
    expect(result.history.map((period) => period.status)).toEqual([
      'pending', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending', 'saved',
    ]);
  });

  it('ignores savings dated in the future and counts savings made before the account date', () => {
    const result = computeStreak(input({ trackingStart: '2026-12-25', savedDates: ['2026-12-24', '2026-12-26'] }));

    expect(result.currentStreak).toBe(1);
    expect(result.savedThisPeriod).toBe(false);
  });

  it('works monthly', () => {
    const result = computeStreak(
      input({ frequency: 'monthly', savedDates: ['2026-10-03', '2026-11-30', '2026-12-01'], trackingStart: '2026-09-15' }),
    );

    expect(result).toEqual(expect.objectContaining({ currentStreak: 3, savedThisPeriod: true, nextPeriodStart: '2027-01-01' }));
    expect(result.history.slice(-4)).toEqual([
      { key: '2026-09', label: 'Sep', status: 'missed' },
      { key: '2026-10', label: 'Oct', status: 'saved' },
      { key: '2026-11', label: 'Nov', status: 'saved' },
      { key: '2026-12', label: 'Dec', status: 'saved' },
    ]);
  });
});

describe('evaluateBadges', () => {
  const now = new Date('2026-12-25T10:00:00Z');
  const facts = {
    frequency: 'weekly' as const,
    hasSaved: true,
    planSaved: false,
    planWithTarget: false,
    longestStreak: 1,
    freezesAvailable: 0,
    freezeUsed: false,
    goalCompleted: false,
    bestGoalProgress: 0.4,
  };

  it('lists the seven badges with progress and unlocks the ones just earned', () => {
    const { badges, newlyUnlocked } = evaluateBadges(facts, {}, now);

    expect(badges.map((badge) => [badge.id, badge.tier, badge.progress, badge.unlockedAt])).toEqual([
      ['first-step', 'bronze', 1, now.toISOString()],
      ['planner', 'bronze', 0, null],
      ['streak-starter', 'bronze', 0.5, null],
      ['ice-cool', 'silver', 0, null],
      ['streak-keeper', 'silver', 0.08, null],
      ['goal-getter', 'gold', 0.4, null],
      ['streak-legend', 'gold', 0.02, null],
    ]);
    expect(newlyUnlocked).toEqual({ 'first-step': now.toISOString() });
    expect(badges[2].description).toBe('Reach a 2-week savings streak');
  });

  it('keeps badges earned earlier, even when no longer met', () => {
    const earned = '2026-06-01T08:00:00.000Z';
    const { badges, newlyUnlocked } = evaluateBadges({ ...facts, hasSaved: false }, { 'first-step': earned, 'streak-legend': earned }, now);

    expect(badges.find((badge) => badge.id === 'first-step')).toEqual(expect.objectContaining({ unlockedAt: earned, progress: 1 }));
    expect(badges.find((badge) => badge.id === 'streak-legend')).toEqual(expect.objectContaining({ unlockedAt: earned, progress: 1 }));
    expect(newlyUnlocked).toEqual({});
  });

  it('describes streak badges in the current rhythm', () => {
    const { badges } = evaluateBadges({ ...facts, frequency: 'daily', longestStreak: 30 }, {}, now);

    expect(badges.find((badge) => badge.id === 'streak-keeper')).toEqual(
      expect.objectContaining({ description: 'Reach a 30-day savings streak', progress: 1, unlockedAt: now.toISOString() }),
    );
  });

  it('unlocks Planner only for a plan with a target, and Goal getter for a completed goal', () => {
    const { badges } = evaluateBadges({ ...facts, planSaved: true, planWithTarget: true, goalCompleted: true }, {}, now);

    expect(badges.find((badge) => badge.id === 'planner')?.unlockedAt).toBe(now.toISOString());
    expect(badges.find((badge) => badge.id === 'goal-getter')?.unlockedAt).toBe(now.toISOString());
  });
});
