import { DEFAULT_REMINDERS, type ReminderPrefs } from './reminder-plan';

/** Reminders are a phone feature: a closed web page can't notify. */
export const remindersSupported = false;

export async function getReminderPrefs(): Promise<ReminderPrefs> {
  return DEFAULT_REMINDERS;
}
export async function setReminderPrefs() {}
export async function ensureNotificationPermission(): Promise<boolean> {
  return false;
}
export async function scheduleDailyReminders() {}
export async function scheduleLearningReminder() {}
export async function cancelLearningReminder() {}
