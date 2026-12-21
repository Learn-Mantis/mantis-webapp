import { router } from 'expo-router';
import { Bell } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Toggle } from '@/components/ui/controls';
import { Picker, TextField } from '@/components/ui/Field';
import { Page, TopBar } from '@/components/ui/Page';
import { Card, H2 } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { stats } from '@/features/flashcards/api';
import {
  cancelAllReminders,
  ensureNotificationPermission,
  getReminderPrefs,
  remindersSupported,
  scheduleDailyReminders,
  setReminderPrefs,
} from '@/features/flashcards/reminders';
import { DEFAULT_CONFIG, type SchedConfig } from '@/features/flashcards/scheduler';
import { useFlashcards } from '@/features/flashcards/store';
import { useTheme } from '@/lib/theme';

const steps = (s: string) =>
  s
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);

export default function FlashcardSettings() {
  const { c } = useTheme();
  const toast = useToast();
  const { cfg, updateConfig, totals, reload } = useFlashcards();
  const [f, setF] = useState(() => toForm(cfg));
  const [saving, setSaving] = useState(false);
  const [remind, setRemind] = useState(false);
  const [time, setTime] = useState('20:00');

  const [formFor, setFormFor] = useState(cfg);
  if (formFor !== cfg) {
    setFormFor(cfg);
    setF(toForm(cfg));
  }
  useEffect(() => {
    getReminderPrefs().then((p) => {
      setRemind(p.enabled);
      setTime(`${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`);
    });
  }, []);

  const set = (k: keyof typeof f) => (v: string) => setF((cur) => ({ ...cur, [k]: v }));

  async function save() {
    const num = (v: string, min: number, max: number, name: string) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${name}: enter a number from ${min} to ${max}`);
      return n;
    };
    setSaving(true);
    try {
      const next: SchedConfig = {
        newPerDay: Math.round(num(f.newPerDay, 0, 9999, 'New cards/day')),
        reviewsPerDay: Math.round(num(f.reviewsPerDay, 0, 99999, 'Maximum reviews/day')),
        learnSteps: steps(f.learnSteps),
        relearnSteps: steps(f.relearnSteps),
        graduatingInterval: Math.round(num(f.graduatingInterval, 1, 365, 'Graduating interval')),
        easyInterval: Math.round(num(f.easyInterval, 1, 365, 'Easy interval')),
        startingEase: num(f.startingEase, 1.3, 5, 'Starting ease'),
        easyBonus: num(f.easyBonus, 1, 5, 'Easy bonus'),
        hardInterval: num(f.hardInterval, 0.5, 2, 'Hard interval'),
        intervalModifier: num(f.intervalModifier, 0.5, 2, 'Interval modifier'),
        maxInterval: Math.round(num(f.maxInterval, 1, 36500, 'Maximum interval')),
        dayStartHour: Math.round(num(f.dayStartHour, 0, 23, 'Next day starts at')),
        newOrder: f.newOrder,
      };
      await updateConfig(next);

      const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
      if (remind && !m) throw new Error('Reminder time: use HH:MM, e.g. 20:00');
      if (remindersSupported) {
        if (remind) {
          const ok = await ensureNotificationPermission();
          if (!ok) {
            setRemind(false);
            throw new Error('Notifications are off for Mantis. Turn them on in Android settings.');
          }
          await setReminderPrefs({ enabled: true, hour: Number(m![1]) % 24, minute: Number(m![2]) % 60 });
          const s = await stats();
          await scheduleDailyReminders(s, totals.new);
        } else {
          await setReminderPrefs({ enabled: false, hour: m ? Number(m[1]) : 20, minute: m ? Number(m[2]) : 0 });
          await cancelAllReminders();
        }
      }
      reload();
      toast('Saved');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Page focus>
      <TopBar onBack={() => router.back()} title="Study options" />

      <H2>Reminders</H2>
      <Card style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Bell size={18} strokeWidth={1.75} color={c.fg2} />
          <View style={{ flex: 1 }}>
            <T size={15} weight={500}>
              Daily reminder
            </T>
            <T size={13} tone="fg3">
              {remindersSupported ? 'Tells you how many cards are due' : 'Reminders work in the Android app'}
            </T>
          </View>
          <Toggle value={remind} onChange={(v) => remindersSupported && setRemind(v)} />
        </View>
        {remind && <TextField label="Time" value={time} onChangeText={setTime} placeholder="20:00" keyboardType="numbers-and-punctuation" />}
      </Card>

      <H2>Daily limits</H2>
      <Card style={{ gap: 14 }}>
        <TextField label="New cards/day" keyboardType="number-pad" value={f.newPerDay} onChangeText={set('newPerDay')} hint="Per deck, like Anki." />
        <TextField label="Maximum reviews/day" keyboardType="number-pad" value={f.reviewsPerDay} onChangeText={set('reviewsPerDay')} />
        <Picker
          label="New card order"
          value={f.newOrder}
          options={[
            { value: 'sequential', label: 'In deck order' },
            { value: 'random', label: 'Random' },
          ]}
          onChange={(v) => setF((cur) => ({ ...cur, newOrder: v }))}
        />
      </Card>

      <H2>Learning</H2>
      <Card style={{ gap: 14 }}>
        <TextField label="Learning steps (minutes)" value={f.learnSteps} onChangeText={set('learnSteps')} hint="Space-separated, e.g. 1 10. Use 1440 for one day." />
        <TextField label="Graduating interval (days)" keyboardType="number-pad" value={f.graduatingInterval} onChangeText={set('graduatingInterval')} />
        <TextField label="Easy interval (days)" keyboardType="number-pad" value={f.easyInterval} onChangeText={set('easyInterval')} />
        <TextField label="Relearning steps (minutes)" value={f.relearnSteps} onChangeText={set('relearnSteps')} hint="For cards you forget. Leave empty to skip relearning." />
      </Card>

      <H2>Advanced</H2>
      <Card style={{ gap: 14 }}>
        <TextField label="Starting ease" keyboardType="decimal-pad" value={f.startingEase} onChangeText={set('startingEase')} hint="2.5 = 250%, Anki’s default." />
        <TextField label="Easy bonus" keyboardType="decimal-pad" value={f.easyBonus} onChangeText={set('easyBonus')} />
        <TextField label="Hard interval" keyboardType="decimal-pad" value={f.hardInterval} onChangeText={set('hardInterval')} />
        <TextField label="Interval modifier" keyboardType="decimal-pad" value={f.intervalModifier} onChangeText={set('intervalModifier')} hint="Below 1 shows cards sooner (higher retention), above 1 later." />
        <TextField label="Maximum interval (days)" keyboardType="number-pad" value={f.maxInterval} onChangeText={set('maxInterval')} />
        <TextField label="Next day starts at (hour)" keyboardType="number-pad" value={f.dayStartHour} onChangeText={set('dayStartHour')} hint="4 means 4 AM, like Anki." />
      </Card>

      <Button size="lg" fullWidth loading={saving} onPress={save}>
        Save
      </Button>
      <Button variant="ghost" fullWidth onPress={() => setF(toForm(DEFAULT_CONFIG))}>
        Restore Anki defaults
      </Button>
    </Page>
  );
}

function toForm(cfg: SchedConfig) {
  return {
    newPerDay: String(cfg.newPerDay),
    reviewsPerDay: String(cfg.reviewsPerDay),
    learnSteps: cfg.learnSteps.join(' '),
    relearnSteps: cfg.relearnSteps.join(' '),
    graduatingInterval: String(cfg.graduatingInterval),
    easyInterval: String(cfg.easyInterval),
    startingEase: String(cfg.startingEase),
    easyBonus: String(cfg.easyBonus),
    hardInterval: String(cfg.hardInterval),
    intervalModifier: String(cfg.intervalModifier),
    maxInterval: String(cfg.maxInterval),
    dayStartHour: String(cfg.dayStartHour),
    newOrder: cfg.newOrder,
  };
}
