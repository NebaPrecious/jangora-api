import { SetMetadata } from '@nestjs/common';

export const NOTIFY_AFTER_KEY = 'notify-after';

/** What to look at after a successful request to see whether the user should be notified. */
export type NotifyCheck = 'budget' | 'savings';

/**
 * Marks a route that can change what the user should be told about. After the route succeeds the
 * notification triggers run the listed checks (budget thresholds, savings goals and streaks).
 * Lives in `common` so feature modules can mark their routes without depending on notifications.
 */
export const NotifyAfter = (...checks: NotifyCheck[]) => SetMetadata(NOTIFY_AFTER_KEY, checks);
