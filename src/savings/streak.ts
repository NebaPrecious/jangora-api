/**
 * Savings streaks (the app's "Streaks & badges" screen), worked out from the days the user saved.
 *
 * Rules, as the app explains them:
 * - The user picks a rhythm: daily, weekly (Monday to Sunday) or monthly. Weekly is the default.
 * - A period counts as saved when any saving is recorded in it (a goal deposit or a daily saving).
 * - A missed period is covered automatically by a streak freeze when one is available; the streak
 *   then carries on without growing.
 * - Freezes: +1 each time the streak reaches a multiple of 7 periods, at most 2 held at once.
 * - Switching rhythm starts a new streak; badges already earned are kept.
 *
 * Everything here works on local calendar dates (YYYY-MM-DD) in the user's time zone.
 */

export type StreakFrequency = 'daily' | 'weekly' | 'monthly';
export type PeriodStatus = 'saved' | 'frozen' | 'missed' | 'current' | 'pending';

export const STREAK_FREQUENCIES: readonly StreakFrequency[] = ['daily', 'weekly', 'monthly'];
export const DEFAULT_STREAK_FREQUENCY: StreakFrequency = 'weekly';

/** Same milestones as the app (it celebrates when the streak lands on one). */
export const STREAK_MILESTONES: Record<StreakFrequency, number[]> = {
  daily: [3, 7, 14, 30, 60, 100, 365],
  weekly: [2, 4, 8, 12, 26, 52],
  monthly: [2, 3, 6, 12, 24],
};

export const MAX_FREEZES = 2;
export const PERIODS_PER_FREEZE = 7;
/** Periods shown in the history row: the current one and the seven before it. */
export const HISTORY_LENGTH = 8;

const UNITS: Record<StreakFrequency, { singular: string; plural: string }> = {
  daily: { singular: 'day', plural: 'days' },
  weekly: { singular: 'week', plural: 'weeks' },
  monthly: { singular: 'month', plural: 'months' },
};

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface StreakPeriod {
  key: string;
  label: string;
  status: PeriodStatus;
}

interface LocalDate {
  year: number;
  month: number;
  day: number;
}

const pad = (value: number) => String(value).padStart(2, '0');

export function parseDateKey(key: string): LocalDate {
  const [year, month, day] = key.split('-').map(Number);
  return { year, month, day };
}

/** Normalises a date whose month/day may be out of range (e.g. day 32) and formats it as YYYY-MM-DD. */
export function toDateKey(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** First day (YYYY-MM-DD) of the period that contains `dateKey`. */
export function periodStartOf(dateKey: string, frequency: StreakFrequency): string {
  const { year, month, day } = parseDateKey(dateKey);

  if (frequency === 'daily') return toDateKey(year, month, day);
  if (frequency === 'monthly') return toDateKey(year, month, 1);

  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return toDateKey(year, month, day - ((weekday + 6) % 7));
}

/** First day of the period `steps` periods after (or before, when negative) the one starting on `start`. */
export function shiftPeriod(start: string, frequency: StreakFrequency, steps: number): string {
  const { year, month, day } = parseDateKey(start);

  if (frequency === 'daily') return toDateKey(year, month, day + steps);
  if (frequency === 'weekly') return toDateKey(year, month, day + steps * 7);
  return toDateKey(year, month + steps, 1);
}

/** The key the app sees: the first day for days and weeks (weeks start on Monday), YYYY-MM for months. */
export function periodKey(start: string, frequency: StreakFrequency): string {
  return frequency === 'monthly' ? start.slice(0, 7) : start;
}

/** Short label under each dot: "30/11" for days and weeks, "Nov" for months. */
export function periodLabel(start: string, frequency: StreakFrequency): string {
  const { month, day } = parseDateKey(start);
  return frequency === 'monthly' ? MONTH_LABELS[month - 1] : `${pad(day)}/${pad(month)}`;
}

export function nextMilestoneFor(frequency: StreakFrequency, currentStreak: number): number | null {
  return STREAK_MILESTONES[frequency].find((milestone) => milestone > currentStreak) ?? null;
}

export interface StreakInput {
  frequency: StreakFrequency;
  /** Today, in the user's time zone. */
  today: string;
  /** Local dates with at least one saving (any order, duplicates allowed). */
  savedDates: string[];
  /** First day the user could have saved (account creation); earlier periods show as "pending". */
  trackingStart: string;
  /** Day the current rhythm was chosen when the user switched rhythm; the streak restarts in that period. */
  planStart: string | null;
}

export interface StreakComputation {
  currentStreak: number;
  /** Best streak ever in this rhythm. */
  longestStreak: number;
  freezesAvailable: number;
  savedThisPeriod: boolean;
  /** True when a freeze has ever covered a missed period in this rhythm. */
  freezeUsed: boolean;
  /** First day of the current period and of the next one. */
  currentPeriodStart: string;
  nextPeriodStart: string;
  history: StreakPeriod[];
}

/** Walks every period from the first tracked one to today and applies the streak rules. */
export function computeStreak(input: StreakInput): StreakComputation {
  const { frequency, today } = input;
  const current = periodStartOf(today, frequency);
  const savedPeriods = new Set(
    input.savedDates.filter((date) => date <= today).map((date) => periodStartOf(date, frequency)),
  );

  const earliestSaved = [...savedPeriods].sort()[0];
  let first = periodStartOf(input.trackingStart <= today ? input.trackingStart : today, frequency);
  if (earliestSaved && earliestSaved < first) first = earliestSaved;

  let restart = input.planStart ? periodStartOf(input.planStart, frequency) : null;
  if (restart && restart > current) restart = current;
  const countsFrom = restart && restart > first ? restart : first;

  const statuses = new Map<string, PeriodStatus>();
  let streak = 0;
  let freezes = 0;
  let longest = 0;
  let freezeUsed = false;

  const addSaved = () => {
    streak += 1;
    if (streak % PERIODS_PER_FREEZE === 0) freezes = Math.min(MAX_FREEZES, freezes + 1);
    longest = Math.max(longest, streak);
  };

  for (let period = first; period < current; period = shiftPeriod(period, frequency, 1)) {
    if (period === restart) {
      streak = 0;
      freezes = 0;
    }

    if (savedPeriods.has(period)) {
      addSaved();
      statuses.set(period, 'saved');
    } else if (streak > 0 && freezes > 0) {
      freezes -= 1;
      freezeUsed = true;
      statuses.set(period, 'frozen');
    } else {
      streak = 0;
      statuses.set(period, 'missed');
    }
  }

  if (current === restart) {
    streak = 0;
    freezes = 0;
  }

  const savedThisPeriod = savedPeriods.has(current);
  if (savedThisPeriod) addSaved();

  const history: StreakPeriod[] = [];
  for (let back = HISTORY_LENGTH - 1; back >= 0; back -= 1) {
    const period = shiftPeriod(current, frequency, -back);
    let status: PeriodStatus;

    if (period < countsFrom) status = 'pending';
    else if (period === current) status = savedThisPeriod ? 'saved' : 'current';
    else status = statuses.get(period) ?? 'missed';

    history.push({ key: periodKey(period, frequency), label: periodLabel(period, frequency), status });
  }

  return {
    currentStreak: streak,
    longestStreak: longest,
    freezesAvailable: freezes,
    savedThisPeriod,
    freezeUsed,
    currentPeriodStart: current,
    nextPeriodStart: shiftPeriod(current, frequency, 1),
    history,
  };
}

export type BadgeTier = 'bronze' | 'silver' | 'gold';

export interface Badge {
  id: string;
  title: string;
  description: string;
  icon: string;
  tier: BadgeTier;
  unlockedAt: string | null;
  /** 0-1 progress towards unlocking. */
  progress: number;
}

/** Streak length each streak badge asks for, per rhythm (all of them are app milestones). */
export const STREAK_BADGE_TARGETS: Record<'streak-starter' | 'streak-keeper' | 'streak-legend', Record<StreakFrequency, number>> = {
  'streak-starter': { daily: 3, weekly: 2, monthly: 2 },
  'streak-keeper': { daily: 30, weekly: 12, monthly: 6 },
  'streak-legend': { daily: 100, weekly: 52, monthly: 12 },
};

export interface BadgeFacts {
  frequency: StreakFrequency;
  hasSaved: boolean;
  /** The user saved a plan with a target amount above zero. */
  planWithTarget: boolean;
  /** The user saved a plan (any target). */
  planSaved: boolean;
  longestStreak: number;
  freezesAvailable: number;
  freezeUsed: boolean;
  goalCompleted: boolean;
  /** Best progress (0-1) of any savings goal. */
  bestGoalProgress: number;
}

interface BadgeDefinition {
  id: string;
  title: string;
  icon: string;
  tier: BadgeTier;
  description: (frequency: StreakFrequency) => string;
  /** 0-1; the badge unlocks at 1. */
  progress: (facts: BadgeFacts) => number;
}

const streakDescription = (id: keyof typeof STREAK_BADGE_TARGETS) => (frequency: StreakFrequency) => {
  const target = STREAK_BADGE_TARGETS[id][frequency];
  return `Reach a ${target}-${UNITS[frequency].singular} savings streak`;
};

const streakProgress = (id: keyof typeof STREAK_BADGE_TARGETS) => (facts: BadgeFacts) =>
  facts.longestStreak / STREAK_BADGE_TARGETS[id][facts.frequency];

/** The badges, in the order the app lists them. */
export const BADGES: BadgeDefinition[] = [
  {
    id: 'first-step',
    title: 'First step',
    icon: 'footsteps-outline',
    tier: 'bronze',
    description: () => 'Record your first saving',
    progress: (facts) => (facts.hasSaved ? 1 : 0),
  },
  {
    id: 'planner',
    title: 'Planner',
    icon: 'pie-chart-outline',
    tier: 'bronze',
    description: () => 'Set a savings plan with a target',
    progress: (facts) => (facts.planWithTarget ? 1 : facts.planSaved ? 0.5 : 0),
  },
  {
    id: 'streak-starter',
    title: 'On fire',
    icon: 'flame',
    tier: 'bronze',
    description: streakDescription('streak-starter'),
    progress: streakProgress('streak-starter'),
  },
  {
    id: 'ice-cool',
    title: 'Ice cool',
    icon: 'snow',
    tier: 'silver',
    description: () => 'Let a streak freeze save your streak',
    progress: (facts) => (facts.freezeUsed ? 1 : facts.freezesAvailable > 0 ? 0.5 : 0),
  },
  {
    id: 'streak-keeper',
    title: 'Habit keeper',
    icon: 'bonfire-outline',
    tier: 'silver',
    description: streakDescription('streak-keeper'),
    progress: streakProgress('streak-keeper'),
  },
  {
    id: 'goal-getter',
    title: 'Goal getter',
    icon: 'trophy-outline',
    tier: 'gold',
    description: () => 'Complete a savings goal',
    progress: (facts) => (facts.goalCompleted ? 1 : Math.min(facts.bestGoalProgress, 0.99)),
  },
  {
    id: 'streak-legend',
    title: 'Legend',
    icon: 'diamond-outline',
    tier: 'gold',
    description: streakDescription('streak-legend'),
    progress: streakProgress('streak-legend'),
  },
];

/**
 * The badge list with progress. `unlocked` holds when each badge was first earned (kept for good, even
 * after switching rhythm); badges earned now are added to `newlyUnlocked` with `now` so they can be saved.
 */
export function evaluateBadges(
  facts: BadgeFacts,
  unlocked: Record<string, string>,
  now: Date,
): { badges: Badge[]; newlyUnlocked: Record<string, string> } {
  const newlyUnlocked: Record<string, string> = {};

  const badges = BADGES.map((definition) => {
    const progress = Math.max(0, Math.min(1, definition.progress(facts)));
    let unlockedAt = unlocked[definition.id] ?? null;

    if (!unlockedAt && progress >= 1) {
      unlockedAt = now.toISOString();
      newlyUnlocked[definition.id] = unlockedAt;
    }

    return {
      id: definition.id,
      title: definition.title,
      description: definition.description(facts.frequency),
      icon: definition.icon,
      tier: definition.tier,
      unlockedAt,
      progress: unlockedAt ? 1 : Math.round(progress * 100) / 100,
    };
  });

  return { badges, newlyUnlocked };
}
