import type { DeckNode, Stats } from './api';
import { flattenTree } from './api';

/**
 * The person's study plan: a daily goal, which weekdays they study, which deck
 * each day is for, and when reminders go off. It's saved in the account's user
 * metadata, so it follows them between the phone and the website.
 */
export interface StudyPlan {
  /** Cards (or minutes) to do on each study day. */
  target: number;
  unit: 'cards' | 'minutes';
  /** Study days, Monday first. */
  days: boolean[];
  /** Deck to focus on each weekday, Monday first (null = everything due). */
  decks: (string | null)[];
  /** Finish-by date (YYYY-MM-DD) for the pace calculator. */
  finishBy: string | null;
}

export const PLAN_KEY = 'fc_plan';
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DEFAULT_PLAN: StudyPlan = {
  target: 50,
  unit: 'cards',
  days: Array(7).fill(true),
  decks: Array(7).fill(null),
  finishBy: null,
};

/** Reads a stored plan, falling back field by field on anything malformed. */
export function parsePlan(raw: unknown): StudyPlan {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<StudyPlan>;
  const week = <V,>(v: unknown, ok: (x: unknown) => boolean, fallback: V[]) => (Array.isArray(v) && v.length === 7 && v.every(ok) ? (v as V[]) : fallback);
  return {
    target: typeof p.target === 'number' && p.target >= 1 && p.target <= 2000 ? Math.round(p.target) : DEFAULT_PLAN.target,
    unit: p.unit === 'minutes' ? 'minutes' : 'cards',
    days: week<boolean>(p.days, (x) => typeof x === 'boolean', DEFAULT_PLAN.days),
    decks: week<string | null>(p.decks, (x) => x === null || typeof x === 'string', DEFAULT_PLAN.decks),
    finishBy: typeof p.finishBy === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.finishBy) ? p.finishBy : null,
  };
}

/** Monday-first weekday of the study day `at` falls in (days roll over at dayStartHour). */
export function weekdayIndex(at: Date, dayStartHour: number): number {
  return (new Date(at.getTime() - dayStartHour * 3_600_000).getDay() + 6) % 7;
}

export interface GoalProgress {
  done: number;
  target: number;
  met: boolean;
  /** Today is a rest day in the plan. */
  rest: boolean;
}

export function goalProgress(plan: StudyPlan, stats: Pick<Stats, 'today'> | null, weekday: number): GoalProgress {
  const done = !stats ? 0 : plan.unit === 'minutes' ? Math.floor(stats.today.time_ms / 60000) : stats.today.reviews;
  return { done, target: plan.target, met: done >= plan.target, rest: !plan.days[weekday] };
}

/** The deck planned for a weekday, if it still exists. */
export function plannedDeck(plan: StudyPlan, tree: DeckNode[], weekday: number): DeckNode | null {
  const id = plan.days[weekday] ? plan.decks[weekday] : null;
  return id ? (flattenTree(tree).find((n) => n.deck.id === id) ?? null) : null;
}

/** Study days from today up to and including `finishBy`. */
export function studyDaysUntil(plan: StudyPlan, finishBy: string, today = new Date()): number {
  const [y, m, d] = finishBy.split('-').map(Number);
  const end = new Date(y, m - 1, d);
  if (end.getFullYear() !== y || end.getMonth() !== m - 1 || end.getDate() !== d) return 0;
  const cur = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let n = 0;
  for (let i = 0; i < 3660 && cur <= end; i++) {
    if (plan.days[(cur.getDay() + 6) % 7]) n++;
    cur.setDate(cur.getDate() + 1);
  }
  return n;
}
