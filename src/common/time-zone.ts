import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export const DEFAULT_TIME_ZONE = 'UTC';
export const TIME_ZONE_HEADER = 'x-timezone';

/** Returns `value` when it is a real IANA time zone name (e.g. "Africa/Douala"), otherwise UTC. */
export function resolveTimeZone(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    return DEFAULT_TIME_ZONE;
  }

  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: value.trim() }).resolvedOptions().timeZone;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

/** The time zone the app sent in the `X-Timezone` header, or UTC when missing or not valid. */
export const UserTimeZone = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const request = context.switchToHttp().getRequest<Request>();
  return resolveTimeZone(request.headers[TIME_ZONE_HEADER]);
});

export interface MonthRange {
  /** Calendar month number in the user's time zone, 1-12. */
  month: number;
  year: number;
  /** First instant of this month in the user's time zone. */
  start: Date;
  /** First instant of the next month. */
  next: Date;
  /** First instant of the previous month. */
  previous: Date;
}

/** Offset of `timeZone` from UTC at `instant`, in milliseconds (positive east of UTC). */
function offsetAt(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));

  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The instant a local calendar day starts in `timeZone`. Months and days outside their range roll over. */
export function startOfLocalDay(year: number, month: number, day: number, timeZone: string): Date {
  const wallClock = Date.UTC(year, month - 1, day);
  const firstGuess = wallClock - offsetAt(new Date(wallClock), timeZone);
  // The offset can differ at the real instant (daylight saving), so settle it with a second pass.
  return new Date(wallClock - offsetAt(new Date(firstGuess), timeZone));
}

function startOfLocalMonth(year: number, month: number, timeZone: string): Date {
  return startOfLocalDay(year, month, 1, timeZone);
}

/** True for a real IANA time zone name (unlike resolveTimeZone, which turns anything unknown into UTC). */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) {
    return false;
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value.trim() });
    return true;
  } catch {
    return false;
  }
}

export interface LocalClock {
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** 0 = Sunday ... 6 = Saturday */
  weekday: number;
}

/** What the wall clock reads in `timeZone` at `now`. */
export function getLocalClock(now: Date, timeZone: string = DEFAULT_TIME_ZONE): LocalClock {
  const zone = resolveTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const year = get('year');
  const month = get('month');
  const day = get('day');

  return {
    date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    year,
    month,
    day,
    hour: get('hour'),
    minute: get('minute'),
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

/** The calendar month containing `now` for someone in `timeZone`. */
export function getMonthRange(now: Date, timeZone: string = DEFAULT_TIME_ZONE): MonthRange {
  const zone = resolveTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric' }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);

  return {
    month,
    year,
    start: startOfLocalMonth(year, month, zone),
    next: startOfLocalMonth(year, month + 1, zone),
    previous: startOfLocalMonth(year, month - 1, zone),
  };
}
