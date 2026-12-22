import 'react-native-url-polyfill/auto';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { authStorage } from './auth-storage';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anon = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && anon);

/** Singleton client. Sessions persist on the device: see auth-storage. */
export const supabase: SupabaseClient = createClient(url ?? 'https://placeholder.supabase.co', anon ?? 'placeholder', {
  auth: {
    storage: authStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === 'web',
  },
});

// Refresh tokens only while the app is in the foreground (Supabase's RN guidance).
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

/**
 * The person whose login is saved here. Reading it needs no network: offline,
 * Supabase can't renew an expired login and reports nobody signed in.
 */
export async function storedUser(): Promise<User | null> {
  if (!url) return null;
  try {
    const raw = await authStorage.getItem(`sb-${new URL(url).hostname.split('.')[0]}-auth-token`);
    return (JSON.parse(raw ?? 'null') as { user?: User } | null)?.user ?? null;
  } catch {
    return null;
  }
}
export const storedUserId = async (): Promise<string | undefined> => (await storedUser())?.id;

/** The device's IANA time zone, used for "today" in daily limits and stats. */
export function timeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}
