import type { DeckNode, Stats } from './api';
import { goalProgress, plannedDeck, weekdayIndex, type StudyPlan } from './plan';

export interface ReminderTime {
  hour: number;
  minute: number;
}
export interface ReminderPrefs {
  enabled: boolean;
  times: ReminderTime[];
}
export const DEFAULT_REMINDERS: ReminderPrefs = { enabled: false, times: [{ hour: 20, minute: 0 }] };

export interface ReminderInput {
  stats: Pick<Stats, 'forecast' | 'today'>;
  plan: StudyPlan;
  tree: DeckNode[];
  newAvailable: number;
  dayStartHour: number;
}

/** What to send and when, for the next two weeks: study days only, and not once today's goal is met. */
export function planReminders(times: ReminderTime[], { stats, plan, tree, newAvailable, dayStartHour }: ReminderInput, now = new Date()): { at: Date; body: string }[] {
  const out: { at: Date; body: string }[] = [];
  const goal = goalProgress(plan, stats, weekdayIndex(now, dayStartHour));
  const studyDate = new Date(now.getTime() - dayStartHour * 3_600_000);
  const unit = (n: number) => (plan.unit === 'minutes' ? (n === 1 ? 'minute' : 'minutes') : n === 1 ? 'card' : 'cards');
  for (let day = 0; day < 14; day++) {
    for (const t of times) {
      // A 1 AM reminder belongs to the study day that started the morning before.
      const date = studyDate.getDate() + day + (t.hour < dayStartHour ? 1 : 0);
      const at = new Date(studyDate.getFullYear(), studyDate.getMonth(), date, t.hour, t.minute, 0, 0);
      if (at <= now) continue;
      const weekday = weekdayIndex(at, dayStartHour);
      if (!plan.days[weekday] || (day === 0 && goal.met)) continue;
      const due = stats.forecast.find((f) => f.day === day)?.due ?? 0;
      if (!due && !newAvailable) continue;
      const deck = plannedDeck(plan, tree, weekday)?.deck.title;
      const left = day === 0 && goal.done > 0 ? goal.target - goal.done : null;
      const parts = [
        left != null ? `${left} ${unit(left)} left to reach today’s goal.` : `Today’s goal: ${plan.target} ${unit(plan.target)}.`,
        deck ? `Planned: ${deck}.` : due ? `${due} due for review.` : 'New cards are waiting.',
      ];
      out.push({ at, body: parts.join(' ') });
    }
  }
  return out;
}
