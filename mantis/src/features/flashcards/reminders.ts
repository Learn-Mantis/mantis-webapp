import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import type { Stats } from './api';

/**
 * Study reminders (Android / iOS local notifications, no server needed):
 *  - a daily reminder at the chosen time for the next 14 days, each saying how
 *    many cards will be due that day (from the review forecast);
 *  - a "cards are ready again" nudge when a session ends with learning cards
 *    still waiting a few minutes.
 * Rescheduled every time the app refreshes its counts, so the numbers stay true.
 */

export interface ReminderPrefs {
  enabled: boolean;
  hour: number;
  minute: number;
}

export const remindersSupported = Platform.OS !== 'web';
const KEY = 'mantis-reminders-v1';
const CHANNEL = 'reviews';
const DAILY_PREFIX = 'mantis-daily-';
const LEARNING_ID = 'mantis-learning';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export async function getReminderPrefs(): Promise<ReminderPrefs> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as ReminderPrefs;
  } catch {
    // fall through to defaults
  }
  return { enabled: false, hour: 20, minute: 0 };
}

export async function setReminderPrefs(p: ReminderPrefs) {
  await AsyncStorage.setItem(KEY, JSON.stringify(p));
}

/** Asks for permission (Android 13+ shows a prompt) and sets up the channel. */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Flashcard reminders',
      importance: AndroidImportance.HIGH,
    });
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

async function cancelDaily() {
  const all = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    all.filter((n) => n.identifier.startsWith(DAILY_PREFIX)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
}

/** Replaces the daily reminders using the latest forecast and new-card count. */
export async function scheduleDailyReminders(stats: Pick<Stats, 'forecast'>, newAvailable: number) {
  if (!remindersSupported) return;
  const prefs = await getReminderPrefs();
  await cancelDaily();
  if (!prefs.enabled) return;
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) return;

  const now = new Date();
  for (let day = 0; day < 14; day++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, prefs.hour, prefs.minute, 0, 0);
    if (at <= now) continue;
    const due = stats.forecast.find((f) => f.day === day)?.due ?? 0;
    const body =
      due > 0
        ? `${due} ${due === 1 ? 'card is' : 'cards are'} due today. Keep your streak going.`
        : newAvailable > 0
          ? `Nothing due. Learn a few new cards today?`
          : `You're all caught up. Nice.`;
    if (due === 0 && newAvailable === 0) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: `${DAILY_PREFIX}${day}`,
      content: { title: 'Mantis flashcards', body, data: { url: '/flashcards' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
    });
  }
}

/** One-off nudge when learning cards come back after the session ended. */
export async function scheduleLearningReminder(at: Date, count: number) {
  if (!remindersSupported || count <= 0) return;
  const prefs = await getReminderPrefs();
  if (!prefs.enabled) return;
  await Notifications.cancelScheduledNotificationAsync(LEARNING_ID).catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: LEARNING_ID,
    content: {
      title: 'Cards ready again',
      body: `${count} ${count === 1 ? 'card is' : 'cards are'} ready for another look.`,
      data: { url: '/flashcards' },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
  });
}

export async function cancelAllReminders() {
  if (!remindersSupported) return;
  await Notifications.cancelAllScheduledNotificationsAsync();
}
