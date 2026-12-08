import { getMonthRange, resolveTimeZone } from './time-zone';

describe('resolveTimeZone', () => {
  it('keeps a valid IANA zone', () => {
    expect(resolveTimeZone('Africa/Douala')).toBe('Africa/Douala');
  });

  it.each([undefined, '', '   ', 'Not/AZone', 42, ['UTC']])('falls back to UTC for %p', (value) => {
    expect(resolveTimeZone(value)).toBe('UTC');
  });
});

describe('getMonthRange', () => {
  it('matches the UTC month when the zone is UTC', () => {
    const range = getMonthRange(new Date('2026-12-15T10:00:00Z'), 'UTC');

    expect(range.year).toBe(2026);
    expect(range.month).toBe(12);
    expect(range.start.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(range.next.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(range.previous.toISOString()).toBe('2026-11-01T00:00:00.000Z');
  });

  it('puts 23:30 UTC on 30 Nov into December for someone east of UTC (Africa/Douala, UTC+1)', () => {
    const range = getMonthRange(new Date('2026-11-30T23:30:00Z'), 'Africa/Douala');

    expect(range.month).toBe(12);
    expect(range.start.toISOString()).toBe('2026-11-30T23:00:00.000Z');
    expect(range.next.toISOString()).toBe('2026-12-31T23:00:00.000Z');
  });

  it('keeps 00:30 UTC on 1 Dec in November for someone west of UTC (America/New_York)', () => {
    const range = getMonthRange(new Date('2026-12-01T00:30:00Z'), 'America/New_York');

    expect(range.month).toBe(11);
    expect(range.start.toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(range.next.toISOString()).toBe('2026-12-01T05:00:00.000Z');
  });

  it('follows daylight saving changes inside the month', () => {
    // US clocks go back on 1 Nov 2026: 1 Nov starts at UTC-4, 1 Dec at UTC-5.
    const range = getMonthRange(new Date('2026-11-15T12:00:00Z'), 'America/New_York');

    expect(range.start.toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(range.next.toISOString()).toBe('2026-12-01T05:00:00.000Z');
  });

  it('rolls the year over for January and December', () => {
    expect(getMonthRange(new Date('2026-01-10T00:00:00Z'), 'UTC').previous.toISOString()).toBe('2025-12-01T00:00:00.000Z');
  });
});
