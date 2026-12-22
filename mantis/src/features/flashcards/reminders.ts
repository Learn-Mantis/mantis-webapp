import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { DEFAULT_REMINDERS, planReminders, type ReminderInput, type ReminderPrefs } from './reminder-plan';

/**
 * Study reminders (local notifications, no server): at each chosen time on each
 * study day for the next two weeks, plus a nudge when learning cards come back
 * after a session. Rescheduled whenever counts, plan or goal change.
 */
export const remindersSupported = true;
const KEY = 'mantis-reminders-v2';
const OLD_KEY = 'mantis-reminders-v1';
const CHANNEL = 'reviews';
const DAILY_PREFIX = 'mantis-daily-';
const LEARNING_ID = 'mantis-learning';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export async function getReminderPrefs(): Promise<ReminderPrefs> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as ReminderPrefs;
    const old = await AsyncStorage.getItem(OLD_KEY);
    if (old) {
      const { enabled, hour, minute } = JSON.parse(old) as { enabled: boolean; hour: number; minute: number };
      return { enabled, times: [{ hour, minute }] };
    }
  } catch {
    // fall through to defaults
  }
  return DEFAULT_REMINDERS;
}

export async function setReminderPrefs(p: ReminderPrefs) {
  await AsyncStorage.setItem(KEY, JSON.stringify(p));
}

/** Asks for permission (Android 13+ shows a prompt) and sets up the channel. */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Study reminders', importance: AndroidImportance.HIGH });
  }
  if ((await Notifications.getPermissionsAsync()).granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

// One reschedule at a time, so overlapping refreshes can't leave duplicates.
let chain: Promise<unknown> = Promise.resolve();

export function scheduleDailyReminders(input: ReminderInput): Promise<void> {
  const run = chain.then(async () => {
    const prefs = await getReminderPrefs();
    const all = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(all.filter((n) => n.identifier.startsWith(DAILY_PREFIX)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
    if (!prefs.enabled || !(await Notifications.getPermissionsAsync()).granted) return;
    for (const [i, r] of planReminders(prefs.times, input).entries()) {
      await Notifications.scheduleNotificationAsync({
        identifier: `${DAILY_PREFIX}${i}`,
        content: { title: 'Time to study', body: r.body, data: { url: '/flashcards' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: CHANNEL },
      });
    }
  });
  chain = run.catch(() => {});
  return run;
}

/** One-off nudge when learning cards come back after the session ended. */
export async function scheduleLearningReminder(at: Date, count: number) {
  if (count <= 0 || at.getTime() <= Date.now()) return;
  const prefs = await getReminderPrefs();
  if (!prefs.enabled || !(await Notifications.getPermissionsAsync()).granted) return;
  await Notifications.scheduleNotificationAsync({
    identifier: LEARNING_ID,
    content: { title: 'Cards ready again', body: `${count} ${count === 1 ? 'card is' : 'cards are'} ready for another look.`, data: { url: '/flashcards' } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
  });
}

/** Opening a session makes the nudge pointless. */
export async function cancelLearningReminder() {
  await Notifications.cancelScheduledNotificationAsync(LEARNING_ID);
}
