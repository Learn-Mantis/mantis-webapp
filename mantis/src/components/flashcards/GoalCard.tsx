import { router } from 'expo-router';
import { ArrowRight, Check, Target } from 'lucide-react-native';
import { View } from 'react-native';
import { Button } from '@/components/ui/controls';
import { Card, ProgressRing } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { weekdayIndex, WEEKDAYS } from '@/features/flashcards/plan';
import { useFlashcards } from '@/features/flashcards/store';
import { useTheme } from '@/lib/theme';

/** Today's goal: ring, this week at a glance, today's planned deck, and Study. */
export function GoalCard({ compact }: { compact?: boolean }) {
  const { c } = useTheme();
  const { goal, plan, stats, ready, totals, today, cfg } = useFlashcards();
  const due = totals.new + totals.learn + totals.review;
  const toReview = totals.learn + totals.review;
  const unit = (n: number) => (plan.unit === 'minutes' ? 'min' : n === 1 ? 'card' : 'cards');
  const weekday = weekdayIndex(new Date(), cfg.dayStartHour);
  // This week, Monday to today (by_day ends today).
  const week = stats ? stats.by_day.slice(-(weekday + 1)).map((d) => d.reviews) : [];
  const plannedDue = today ? today.due.new + today.due.learn + today.due.review : 0;

  const title = !ready
    ? 'Loading…'
    : goal.met
      ? 'Goal reached today'
      : goal.rest
        ? 'Rest day'
        : `${goal.target - goal.done} ${unit(goal.target - goal.done)} to go`;

  return (
    <Card style={{ gap: 18, padding: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
        <ProgressRing progress={(goal.done / goal.target) * 100}>
          {goal.met ? (
            <Check size={28} strokeWidth={2.5} color={c.onCorrect} />
          ) : (
            <T size={goal.done > 99 ? 16 : 19} lh={22} mono>
              {goal.done}
            </T>
          )}
        </ProgressRing>
        <View style={{ flex: 1, gap: 1 }}>
          <T size={13} tone="fg3">{`Today’s goal · ${goal.target} ${unit(goal.target)}`}</T>
          <T size={17} lh={24} weight={600}>
            {title}
          </T>
          <T size={13} tone="fg3">
            {goal.rest && !goal.done ? 'Reviews can wait until tomorrow.' : stats ? `${goal.done} done · +${stats.today.xp} XP` : ' '}
          </T>
        </View>
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {WEEKDAYS.map((d, i) => {
          const n = week[i] ?? 0;
          const hit = plan.unit === 'cards' ? n >= plan.target : n > 0;
          const future = i > weekday;
          return (
            <View key={d} style={{ alignItems: 'center', gap: 4 }} accessibilityLabel={`${d}: ${future ? (plan.days[i] ? 'study day' : 'rest day') : `${n} cards`}`}>
              <View
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 13,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: hit ? c.correctSolid : n ? c.actionSoft : 'transparent',
                  borderWidth: hit ? 0 : 1.5,
                  borderStyle: plan.days[i] ? 'solid' : 'dashed',
                  borderColor: i === weekday ? c.accent : c.line2,
                }}
              >
                {hit && <Check size={14} strokeWidth={3} color={c.onInverse} />}
              </View>
              <T size={11} weight={i === weekday ? 600 : 400} tone={i === weekday ? 'fg' : 'fg3'}>
                {d[0]}
              </T>
            </View>
          );
        })}
      </View>

      {!compact && (
        <View style={{ gap: 8 }}>
          {today && (
            <Button size="lg" fullWidth disabled={!plannedDue} onPress={() => router.push(`/study/${today.deck.id}`)}>
              {plannedDue ? `Study ${today.deck.title}` : `${today.deck.title} is done`}
            </Button>
          )}
          <Button
            size="lg"
            variant={today ? 'secondary' : 'primary'}
            fullWidth
            disabled={!due}
            onPress={() => router.push('/study/all')}
            icon={today ? undefined : <ArrowRight size={20} strokeWidth={1.75} color={due ? c.onAction : c.fg4} />}
          >
            {!ready ? 'Loading…' : !due ? 'Nothing due' : cfg.limits ? `Study everything due (${due})` : toReview ? `Study now (${toReview} to review)` : 'Study now'}
          </Button>
          <Button variant="ghost" fullWidth icon={<Target size={18} strokeWidth={1.75} color={c.fg2} />} onPress={() => router.push('/goals')}>
            Goals & schedule
          </Button>
        </View>
      )}
    </Card>
  );
}
