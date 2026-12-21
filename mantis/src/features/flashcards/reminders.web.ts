
/** Reminders are a phone feature: on the website these are no-ops. */

export interface ReminderPrefs {
  enabled: boolean;
  hour: number;
  minute: number;
}

export const remindersSupported = false;

export async function getReminderPrefs(): Promise<ReminderPrefs> {
  return { enabled: false, hour: 20, minute: 0 };
}
export async function setReminderPrefs() {}
export async function ensureNotificationPermission(): Promise<boolean> {
  return false;
}
export async function scheduleDailyReminders() {}
export async function scheduleLearningReminder() {}
export async function cancelAllReminders() {}
