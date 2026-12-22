/**
 * Anki's SM-2 scheduler (the v3 scheduler's default, non-FSRS behaviour).
 *
 *  new / learning ─ Again → first learning step     Good → next step, or graduate
 *                   Hard  → repeat step (avg of 1st two) Easy → graduate with easy interval
 *  review         ─ Again → lapse: ease −20%, relearn   Hard → ivl × 1.2, ease −15%
 *                   Good  → ivl × ease                  Easy → ivl × ease × 1.3, ease +15%
 *  relearning     ─ like learning, on the relearning steps; graduates back to review.
 *
 * Day-based intervals become due at the start of the study day (default 4 AM
 * local), exactly like Anki. Intervals get Anki's small random "fuzz" so cards
 * learned together drift apart.
 */

export type CardState = 'new' | 'learning' | 'review' | 'relearning';
export type Rating = 1 | 2 | 3 | 4;

export const RATINGS: { rating: Rating; label: string }[] = [
  { rating: 1, label: 'Again' },
  { rating: 2, label: 'Hard' },
  { rating: 3, label: 'Good' },
  { rating: 4, label: 'Easy' },
];

export interface SchedState {
  state: CardState;
  step: number;
  ease: number;
  intervalDays: number;
  dueAt: string;
  lapses: number;
  reps: number;
  /** Consecutive successful reviews (legacy SM-2 counter). */
  repetitions: number;
}

export interface SchedConfig {
  learnSteps: number[]; // minutes
  relearnSteps: number[]; // minutes
  graduatingInterval: number; // days
  easyInterval: number; // days
  startingEase: number;
  easyBonus: number;
  hardInterval: number;
  intervalModifier: number;
  maxInterval: number; // days
  dayStartHour: number;
  /** Off: study as many cards as you like. On: the two limits below apply. */
  limits: boolean;
  newPerDay: number;
  reviewsPerDay: number;
  newOrder: 'sequential' | 'random';
}

export const DEFAULT_CONFIG: SchedConfig = {
  learnSteps: [1, 10],
  relearnSteps: [10],
  graduatingInterval: 1,
  easyInterval: 4,
  startingEase: 2.5,
  easyBonus: 1.3,
  hardInterval: 1.2,
  intervalModifier: 1,
  maxInterval: 36500,
  dayStartHour: 4,
  limits: false,
  newPerDay: 20,
  reviewsPerDay: 200,
  newOrder: 'sequential',
};

const MIN_EASE = 1.3;
const MINUTE = 60_000;
const DAY = 86_400_000;

export function newCardState(cfg: SchedConfig, now = new Date()): SchedState {
  return {
    state: 'new',
    step: 0,
    ease: cfg.startingEase,
    intervalDays: 0,
    dueAt: now.toISOString(),
    lapses: 0,
    reps: 0,
    repetitions: 0,
  };
}

/** Index of the study day `d` falls in (days roll over at dayStartHour local time). */
export function studyDay(d: Date, dayStartHour: number): number {
  const local = d.getTime() - d.getTimezoneOffset() * MINUTE - dayStartHour * 3_600_000;
  return Math.floor(local / DAY);
}

/** Start of the study day `days` after the current one. */
export function startOfStudyDay(now: Date, days: number, dayStartHour: number): Date {
  const shifted = new Date(now.getTime() - dayStartHour * 3_600_000);
  return new Date(shifted.getFullYear(), shifted.getMonth(), shifted.getDate() + days, dayStartHour, 0, 0, 0);
}

function afterMinutes(now: Date, minutes: number, cfg: SchedConfig): Date {
  // Steps of a day or more behave like day intervals.
  if (minutes >= 1440) return startOfStudyDay(now, Math.round(minutes / 1440), cfg.dayStartHour);
  return new Date(now.getTime() + minutes * MINUTE);
}

function hardDelay(steps: number[], step: number): number {
  const cur = steps[Math.min(step, steps.length - 1)] ?? 1;
  if (step === 0 && steps.length > 1) return (steps[0] + steps[1]) / 2;
  if (steps.length === 1) return Math.min(cur * 1.5, cur + 1440);
  return cur;
}

function fuzz(ivl: number): number {
  if (ivl < 2.5) return ivl;
  const pct = ivl < 7 ? 0.15 : ivl < 20 ? 0.1 : 0.05;
  const delta = Math.max(1, Math.round(ivl * pct));
  return Math.max(2, ivl - delta + Math.floor(Math.random() * (2 * delta + 1)));
}

function clampIvl(ivl: number, cfg: SchedConfig) {
  return Math.max(1, Math.min(cfg.maxInterval, Math.round(ivl)));
}

/** Next state after answering. `withFuzz: false` gives the exact preview intervals. */
export function answerCard(
  prev: SchedState | null,
  rating: Rating,
  cfg: SchedConfig,
  now = new Date(),
  withFuzz = true,
): SchedState {
  const s = prev ?? newCardState(cfg, now);
  const base = { ...s, reps: s.reps + 1 };

  const graduate = (ivl: number): SchedState => {
    const days = clampIvl(withFuzz ? fuzz(ivl) : ivl, cfg);
    return {
      ...base,
      state: 'review',
      step: 0,
      intervalDays: days,
      dueAt: startOfStudyDay(now, days, cfg.dayStartHour).toISOString(),
      repetitions: s.repetitions + 1,
    };
  };

  const stepAt = (state: CardState, step: number, minutes: number): SchedState => ({
    ...base,
    state,
    step,
    dueAt: afterMinutes(now, minutes, cfg).toISOString(),
  });

  if (s.state === 'new' || s.state === 'learning') {
    const steps = cfg.learnSteps.length ? cfg.learnSteps : [];
    if (rating === 4) return graduate(cfg.easyInterval);
    if (!steps.length) return graduate(cfg.graduatingInterval);
    if (rating === 1) return { ...stepAt('learning', 0, steps[0]), repetitions: 0 };
    if (rating === 2) return stepAt('learning', s.step, hardDelay(steps, s.step));
    const next = s.step + 1;
    return next >= steps.length ? graduate(cfg.graduatingInterval) : stepAt('learning', next, steps[next]);
  }

  if (s.state === 'relearning') {
    const steps = cfg.relearnSteps;
    const back = (ivl: number): SchedState => ({
      ...base,
      state: 'review',
      step: 0,
      intervalDays: ivl,
      dueAt: startOfStudyDay(now, ivl, cfg.dayStartHour).toISOString(),
    });
    if (rating === 4) return back(Math.max(1, s.intervalDays + 1));
    if (!steps.length) return back(Math.max(1, s.intervalDays));
    if (rating === 1) return stepAt('relearning', 0, steps[0]);
    if (rating === 2) return stepAt('relearning', s.step, hardDelay(steps, s.step));
    const next = s.step + 1;
    return next >= steps.length ? back(Math.max(1, s.intervalDays)) : stepAt('relearning', next, steps[next]);
  }

  // Review card.
  const ivl = Math.max(1, s.intervalDays);
  const daysLate = Math.max(0, studyDay(now, cfg.dayStartHour) - studyDay(new Date(s.dueAt), cfg.dayStartHour));

  if (rating === 1) {
    const ease = Math.max(MIN_EASE, s.ease - 0.2);
    const lapseIvl = 1;
    const lapsed = { ...base, ease, lapses: s.lapses + 1, repetitions: 0, intervalDays: lapseIvl };
    if (cfg.relearnSteps.length) {
      return {
        ...lapsed,
        state: 'relearning',
        step: 0,
        dueAt: afterMinutes(now, cfg.relearnSteps[0], cfg).toISOString(),
      };
    }
    return {
      ...lapsed,
      state: 'review',
      step: 0,
      dueAt: startOfStudyDay(now, lapseIvl, cfg.dayStartHour).toISOString(),
    };
  }

  const mod = cfg.intervalModifier;
  const hardIvl = clampIvl(Math.max(ivl * cfg.hardInterval * mod, ivl + 1), cfg);
  const goodIvl = clampIvl(Math.max((ivl + daysLate / 2) * s.ease * mod, hardIvl + 1), cfg);
  const easyIvl = clampIvl(Math.max((ivl + daysLate) * s.ease * cfg.easyBonus * mod, goodIvl + 1), cfg);

  const chosen = rating === 2 ? hardIvl : rating === 3 ? goodIvl : easyIvl;
  const ease =
    rating === 2 ? Math.max(MIN_EASE, s.ease - 0.15) : rating === 4 ? s.ease + 0.15 : s.ease;
  const days = clampIvl(withFuzz ? fuzz(chosen) : chosen, cfg);
  return {
    ...base,
    state: 'review',
    step: 0,
    ease: Number(ease.toFixed(2)),
    intervalDays: days,
    dueAt: startOfStudyDay(now, days, cfg.dayStartHour).toISOString(),
    repetitions: s.repetitions + 1,
  };
}

/** "1m", "10m", "1d", "3.2mo", "1.5y": how long until the card comes back. */
export function formatDelay(from: Date, dueAt: string): string {
  const ms = Math.max(0, new Date(dueAt).getTime() - from.getTime());
  const min = ms / MINUTE;
  if (min < 1) return '<1m';
  if (min < 60) return `${Math.round(min)}m`;
  const hours = min / 60;
  if (hours < 20) return `${Math.round(hours)}h`;
  const days = Math.round(ms / DAY);
  if (days < 30) return `${Math.max(1, days)}d`;
  if (days < 365) return `${(days / 30).toFixed(1).replace(/\.0$/, '')}mo`;
  return `${(days / 365).toFixed(1).replace(/\.0$/, '')}y`;
}

/** Button labels under Again / Hard / Good / Easy. */
export function previewIntervals(prev: SchedState | null, cfg: SchedConfig, now = new Date()): Record<Rating, string> {
  const out = {} as Record<Rating, string>;
  for (const { rating } of RATINGS) {
    const next = answerCard(prev, rating, cfg, now, false);
    // Day intervals read in days ("1d"), like Anki, not hours until 4 AM.
    out[rating] = next.state === 'review' ? formatDays(next.intervalDays) : formatDelay(now, next.dueAt);
  }
  return out;
}

function formatDays(days: number): string {
  if (days < 30) return `${days}d`;
  if (days < 365) return `${(days / 30).toFixed(1).replace(/\.0$/, '')}mo`;
  return `${(days / 365).toFixed(1).replace(/\.0$/, '')}y`;
}
