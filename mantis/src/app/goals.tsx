import { router } from 'expo-router';
import { Bell, Plus, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, View } from 'react-native';
import { GoalCard } from '@/components/flashcards/GoalCard';
import { Button, Chip, IconButton, SegmentedControl, Toggle } from '@/components/ui/controls';
import { Picker, TextField } from '@/components/ui/Field';
import { Page, TopBar } from '@/components/ui/Page';
import { Card, H2, Skeleton } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { flattenTree } from '@/features/flashcards/api';
import { studyDaysUntil, WEEKDAYS, type StudyPlan } from '@/features/flashcards/plan';
import { DEFAULT_REMINDERS, type ReminderPrefs } from '@/features/flashcards/reminder-plan';
import { ensureNotificationPermission, getReminderPrefs, remindersSupported, scheduleDailyReminders, setReminderPrefs } from '@/features/flashcards/reminders';
import { useFlashcards } from '@/features/flashcards/store';
import { useTheme } from '@/lib/theme';

const TIMES = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  const m = i % 2 ? '30' : '00';
  return { value: `${h}:${m}`, label: `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}` };
});
const PRESETS = { cards: [20, 50, 100, 200], minutes: [15, 30, 60, 120] };

function inMonths(n: number) {
  const d = new Date();
  d.setMonth(d.getMonth() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function GoalsScreen() {
  const { ready, plan } = useFlashcards();
  return (
    <Page focus>
      <TopBar onBack={() => (router.canGoBack() ? router.back() : router.replace('/flashcards'))} title="Goals & schedule" />
      {/* Remount when the saved plan changes elsewhere (another device, a merge). */}
      {ready ? <Form key={JSON.stringify(plan)} /> : <Skeleton height={240} radius={16} />}
    </Page>
  );
}

function Form() {
  const { c } = useTheme();
  const toast = useToast();
  const { plan: saved, updatePlan, tree, cfg, updateConfig, stats, totals } = useFlashcards();
  const [plan, setPlan] = useState<StudyPlan>(saved);
  const [target, setTarget] = useState(String(saved.target));
  const [paceDeck, setPaceDeck] = useState('');
  const [reminders, setReminders] = useState<ReminderPrefs>(DEFAULT_REMINDERS);
  const [saving, setSaving] = useState(false);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    getReminderPrefs().then(setReminders);
  }, []);

  const patch = (p: Partial<StudyPlan>) => setPlan((cur) => ({ ...cur, ...p }));
  const decks = flattenTree(tree).filter((n) => n.deck.kind !== 'mistakes' && n.cards > 0);
  const deckOptions = decks.map((n) => ({ value: n.deck.id, label: `${'   '.repeat(n.depth)}${n.deck.title}` }));

  // Pace: new cards a day to see every unstudied card by the date. The daily
  // limit applies per top-level deck, so the biggest one sets it.
  const chosen = paceDeck ? decks.filter((n) => n.deck.id === paceDeck) : tree.filter((n) => n.deck.kind !== 'mistakes');
  const unseen = chosen.reduce((a, n) => a + n.unseen, 0);
  const studyDays = plan.finishBy ? studyDaysUntil(plan, plan.finishBy) : 0;
  const perDeck = studyDays ? Math.max(0, ...chosen.map((n) => Math.ceil(n.unseen / studyDays))) : 0;
  const perDay = studyDays ? chosen.reduce((a, n) => a + Math.ceil(n.unseen / studyDays), 0) : 0;

  async function save() {
    const n = Number(target);
    if (!Number.isInteger(n) || n < 1 || n > 2000) return toast('Daily goal: enter a number from 1 to 2000', 'error');
    if (!plan.days.some(Boolean)) return toast('Pick at least one study day', 'error');
    setSaving(true);
    try {
      const next = { ...plan, target: n };
      let prefs = reminders;
      if (remindersSupported) {
        if (prefs.enabled && !(await ensureNotificationPermission())) {
          prefs = { ...prefs, enabled: false };
          setReminders(prefs);
          setBlocked(true);
        } else setBlocked(false);
        await setReminderPrefs(prefs);
      }
      await updatePlan(next);
      if (stats) await scheduleDailyReminders({ stats, plan: next, tree, newAvailable: totals.new, dayStartHour: cfg.dayStartHour });
      if (reminders.enabled && !prefs.enabled) toast('Goals saved. Notifications are blocked for Mantis, so reminders are off.', 'error');
      else toast('Goals saved');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function applyPace() {
    try {
      await updateConfig({ ...cfg, newPerDay: Math.min(9999, perDeck) });
      toast(`New cards set to ${perDeck} a day per deck`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save', 'error');
    }
  }

  return (
    <>
      <GoalCard compact />

      <H2>Daily goal</H2>
      <Card style={{ gap: 14 }}>
        <SegmentedControl
          value={plan.unit}
          onChange={(unit) => {
            patch({ unit });
            setTarget(String(PRESETS[unit][1]));
          }}
          options={[
            { value: 'cards', label: 'Cards' },
            { value: 'minutes', label: 'Minutes' },
          ]}
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {PRESETS[plan.unit].map((n) => (
            <Chip key={n} active={target === String(n)} onPress={() => setTarget(String(n))}>
              {String(n)}
            </Chip>
          ))}
        </View>
        <TextField label={plan.unit === 'cards' ? 'Cards to review each day' : 'Minutes to study each day'} keyboardType="number-pad" value={target} onChangeText={setTarget} />
      </Card>

      <H2>Weekly schedule</H2>
      <Card style={{ gap: 14 }}>
        <T size={13} tone="fg3">
          Tap a day to study or rest. Then give any day a deck to focus on.
        </T>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {WEEKDAYS.map((d, i) => {
            const on = plan.days[i];
            return (
              <Pressable
                key={d}
                accessibilityRole="checkbox"
                accessibilityLabel={d}
                accessibilityState={{ checked: on }}
                onPress={() => patch({ days: plan.days.map((v, j) => (j === i ? !v : v)) })}
                style={{ flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: on ? c.action : c.line2, backgroundColor: on ? c.action : c.surface }}
              >
                <T size={12} weight={600} color={on ? c.onAction : c.fg3}>
                  {d}
                </T>
              </Pressable>
            );
          })}
        </View>
        {WEEKDAYS.map((d, i) =>
          plan.days[i] ? (
            <Picker
              key={d}
              label={d}
              value={deckOptions.some((o) => o.value === plan.decks[i]) ? plan.decks[i]! : ''}
              options={[{ value: '', label: 'Everything due' }, ...deckOptions]}
              onChange={(v) => patch({ decks: plan.decks.map((x, j) => (j === i ? v || null : x)) })}
            />
          ) : null,
        )}
      </Card>

      <H2>Finish by a date</H2>
      <Card style={{ gap: 14 }}>
        <Picker label="Deck" value={paceDeck} options={[{ value: '', label: 'All decks' }, ...deckOptions]} onChange={setPaceDeck} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {[1, 3, 6, 12].map((m) => (
            <Chip key={m} active={plan.finishBy === inMonths(m)} onPress={() => patch({ finishBy: inMonths(m) })}>
              {m === 12 ? '1 year' : m === 1 ? '1 month' : `${m} months`}
            </Chip>
          ))}
        </View>
        <TextField label="Date (YYYY-MM-DD)" placeholder={inMonths(6)} value={plan.finishBy ?? ''} onChangeText={(v) => patch({ finishBy: v.trim() || null })} keyboardType="numbers-and-punctuation" />
        {plan.finishBy ? (
          unseen === 0 ? (
            <T size={14} tone="onCorrect">
              You’ve already seen every card here.
            </T>
          ) : studyDays > 0 ? (
            <>
              <T size={14} tone="fg2">
                {`${unseen.toLocaleString()} unseen cards over ${studyDays} study ${studyDays === 1 ? 'day' : 'days'}: about ${perDay.toLocaleString()} new cards a day.`}
              </T>
              <Button variant="soft" fullWidth disabled={cfg.newPerDay === perDeck} onPress={applyPace}>
                {cfg.newPerDay === perDeck ? `Set to ${perDeck} new a day per deck` : `Use ${perDeck} new a day per deck`}
              </Button>
              <T size={12} tone="fg3">
                Every new card also brings several reviews over the following weeks, so expect more than this in total.
              </T>
            </>
          ) : (
            <T size={14} tone="onIncorrect">
              Enter a future date with at least one study day before it.
            </T>
          )
        ) : null}
      </Card>

      <H2>Reminders</H2>
      <Card style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Bell size={18} strokeWidth={1.75} color={c.fg2} />
          <View style={{ flex: 1 }}>
            <T size={15} weight={500}>
              Remind me to study
            </T>
            <T size={13} tone="fg3">
              {remindersSupported ? 'On your study days, until you reach the goal' : 'Reminders come from the Android app'}
            </T>
          </View>
          {remindersSupported && <Toggle value={reminders.enabled} onChange={(enabled) => setReminders((r) => ({ ...r, enabled }))} />}
        </View>
        {blocked && Platform.OS !== 'web' && (
          <Button variant="secondary" fullWidth onPress={() => Linking.openSettings()}>
            Turn on notifications in settings
          </Button>
        )}
        {reminders.enabled &&
          reminders.times.map((t, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Picker
                  label={reminders.times.length > 1 ? `Reminder ${i + 1}` : 'Time'}
                  value={`${t.hour}:${t.minute < 30 ? '00' : '30'}`}
                  options={TIMES}
                  onChange={(v) => {
                    const [hour, minute] = v.split(':').map(Number);
                    setReminders((r) => ({ ...r, times: r.times.map((x, j) => (j === i ? { hour, minute } : x)) }));
                  }}
                />
              </View>
              {reminders.times.length > 1 && (
                <View style={{ paddingTop: 27 }}>
                  <IconButton label="Remove reminder" onPress={() => setReminders((r) => ({ ...r, times: r.times.filter((_, j) => j !== i) }))}>
                    <X size={18} strokeWidth={1.75} color={c.fg3} />
                  </IconButton>
                </View>
              )}
            </View>
          ))}
        {reminders.enabled && reminders.times.length < 4 && (
          <Button variant="ghost" fullWidth icon={<Plus size={18} strokeWidth={1.75} color={c.fg2} />} onPress={() => setReminders((r) => ({ ...r, times: [...r.times, { hour: 8, minute: 0 }] }))}>
            Add another time
          </Button>
        )}
      </Card>

      <Button size="lg" fullWidth loading={saving} onPress={save}>
        Save
      </Button>
      <Button variant="ghost" fullWidth onPress={() => router.push('/flashcard-settings')}>
        Anki options (limits, steps, intervals)
      </Button>
    </>
  );
}
