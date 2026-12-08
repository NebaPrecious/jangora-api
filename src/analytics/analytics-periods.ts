import { DEFAULT_TIME_ZONE, getLocalClock, startOfLocalDay } from '../common/time-zone';

export type AnalyticsPeriod = 'day' | 'week' | 'month';

export const ANALYTICS_PERIODS: AnalyticsPeriod[] = ['day', 'week', 'month'];

/** How many bars the trend chart shows for each view. */
export const TREND_BUCKETS: Record<AnalyticsPeriod, number> = { day: 14, week: 8, month: 6 };

export interface TrendBucket {
  /** Local calendar date the bucket starts on: the day, the Monday, or the 1st of the month. YYYY-MM-DD. */
  key: string;
  start: Date;
  end: Date;
}

export interface PeriodWindow {
  period: AnalyticsPeriod;
  current: { start: Date; end: Date };
  previous: { start: Date; end: Date };
  /** Oldest first; the last bucket is the current period. */
  buckets: TrendBucket[];
}

export function isAnalyticsPeriod(value: unknown): value is AnalyticsPeriod {
  return typeof value === 'string' && (ANALYTICS_PERIODS as string[]).includes(value);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** A local calendar date as YYYY-MM-DD, rolling over days and months that are out of range. */
function localDateKey(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/**
 * Today / this week (Monday to Sunday) / this month in the user's own time zone,
 * the period before it, and the trend buckets leading up to now.
 */
export function getPeriodWindow(period: AnalyticsPeriod, now: Date, timeZone: string = DEFAULT_TIME_ZONE): PeriodWindow {
  const clock = getLocalClock(now, timeZone);
  const count = TREND_BUCKETS[period];

  // Bucket i counts back from the current one (0 = current).
  const bucketStart = (back: number): { year: number; month: number; day: number } => {
    if (period === 'month') {
      return { year: clock.year, month: clock.month - back, day: 1 };
    }

    const sinceMonday = (clock.weekday + 6) % 7;
    const step = period === 'week' ? 7 : 1;
    const firstDay = period === 'week' ? clock.day - sinceMonday : clock.day;
    return { year: clock.year, month: clock.month, day: firstDay - back * step };
  };

  const toInstant = (point: { year: number; month: number; day: number }) =>
    startOfLocalDay(point.year, point.month, point.day, timeZone);

  const buckets: TrendBucket[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const from = bucketStart(back);
    const to = bucketStart(back - 1);
    buckets.push({
      key: localDateKey(from.year, from.month, from.day),
      start: toInstant(from),
      end: toInstant(to),
    });
  }

  const current = buckets[buckets.length - 1];
  const previousStart = toInstant(bucketStart(1));

  return {
    period,
    current: { start: current.start, end: current.end },
    previous: { start: previousStart, end: current.start },
    buckets,
  };
}

/** The Postgres date_trunc unit that matches a view. */
export function truncUnit(period: AnalyticsPeriod): 'day' | 'week' | 'month' {
  return period;
}
