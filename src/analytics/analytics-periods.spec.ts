import { getPeriodWindow, isAnalyticsPeriod } from './analytics-periods';

const iso = (date: Date) => date.toISOString();

describe('getPeriodWindow', () => {
  // Tuesday 8 December 2026, midday UTC. Douala is UTC+1 all year.
  const now = new Date('2026-12-08T12:00:00.000Z');

  it('day: today, yesterday and the last 14 days in the user zone', () => {
    const window = getPeriodWindow('day', now, 'Africa/Douala');

    expect(iso(window.current.start)).toBe('2026-12-07T23:00:00.000Z');
    expect(iso(window.current.end)).toBe('2026-12-08T23:00:00.000Z');
    expect(iso(window.previous.start)).toBe('2026-12-06T23:00:00.000Z');
    expect(iso(window.previous.end)).toBe(iso(window.current.start));
    expect(window.buckets).toHaveLength(14);
    expect(window.buckets[0].key).toBe('2026-11-25');
    expect(window.buckets[13].key).toBe('2026-12-08');
  });

  it('week: Monday to Sunday, with the previous week and 8 weekly buckets', () => {
    const window = getPeriodWindow('week', now, 'Africa/Douala');

    expect(iso(window.current.start)).toBe('2026-12-06T23:00:00.000Z'); // Monday 7 Dec 00:00 local
    expect(iso(window.current.end)).toBe('2026-12-13T23:00:00.000Z');
    expect(iso(window.previous.start)).toBe('2026-11-29T23:00:00.000Z');
    expect(window.buckets).toHaveLength(8);
    expect(window.buckets[7].key).toBe('2026-12-07');
    expect(window.buckets[0].key).toBe('2026-10-19');
  });

  it('week: a Sunday still belongs to the week that started on the Monday before', () => {
    const sunday = new Date('2026-12-13T12:00:00.000Z');

    expect(getPeriodWindow('week', sunday, 'Africa/Douala').buckets[7].key).toBe('2026-12-07');
  });

  it('month: this month, last month and 6 monthly buckets', () => {
    const window = getPeriodWindow('month', now, 'Africa/Douala');

    expect(iso(window.current.start)).toBe('2026-11-30T23:00:00.000Z');
    expect(iso(window.current.end)).toBe('2026-12-31T23:00:00.000Z');
    expect(iso(window.previous.start)).toBe('2026-10-31T23:00:00.000Z');
    expect(window.buckets.map((bucket) => bucket.key)).toEqual([
      '2026-07-01',
      '2026-08-01',
      '2026-09-01',
      '2026-10-01',
      '2026-11-01',
      '2026-12-01',
    ]);
  });

  it('uses the user local date, not the UTC date', () => {
    // 23:30 UTC on 30 Nov is already 1 December in Douala.
    const lateNovember = new Date('2026-11-30T23:30:00.000Z');

    expect(getPeriodWindow('month', lateNovember, 'Africa/Douala').buckets[5].key).toBe('2026-12-01');
    expect(getPeriodWindow('month', lateNovember, 'UTC').buckets[5].key).toBe('2026-11-01');
    expect(getPeriodWindow('day', lateNovember, 'Africa/Douala').buckets[13].key).toBe('2026-12-01');
  });

  it('rolls back across a year boundary', () => {
    const window = getPeriodWindow('month', new Date('2026-01-10T12:00:00.000Z'), 'UTC');

    expect(window.buckets[0].key).toBe('2025-08-01');
    expect(iso(window.previous.start)).toBe('2025-12-01T00:00:00.000Z');
  });

  it('handles a daylight-saving change inside the month', () => {
    // New York leaves daylight time on 1 Nov 2026: 1 Nov starts at 04:00Z, 1 Dec at 05:00Z.
    const window = getPeriodWindow('month', new Date('2026-11-15T12:00:00.000Z'), 'America/New_York');

    expect(iso(window.current.start)).toBe('2026-11-01T04:00:00.000Z');
    expect(iso(window.current.end)).toBe('2026-12-01T05:00:00.000Z');
  });

  it('has buckets that follow one another with no gaps', () => {
    for (const period of ['day', 'week', 'month'] as const) {
      const { buckets } = getPeriodWindow(period, now, 'America/New_York');

      buckets.slice(1).forEach((bucket, index) => {
        expect(iso(bucket.start)).toBe(iso(buckets[index].end));
      });
    }
  });
});

describe('isAnalyticsPeriod', () => {
  it('accepts day, week and month only', () => {
    expect(isAnalyticsPeriod('day')).toBe(true);
    expect(isAnalyticsPeriod('week')).toBe(true);
    expect(isAnalyticsPeriod('month')).toBe(true);
    expect(isAnalyticsPeriod('year')).toBe(false);
    expect(isAnalyticsPeriod(undefined)).toBe(false);
  });
});
