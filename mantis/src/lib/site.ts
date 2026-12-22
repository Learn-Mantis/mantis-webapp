import { Platform } from 'react-native'

const DEFAULT_WEB_URL = 'https://learn-mantis.github.io/mantis-webapp'

/** Address of the web app (no trailing slash): used for challenge links and email links. */
export function webUrl(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return window.location.origin + (process.env.EXPO_BASE_URL ?? '')
  return (process.env.EXPO_PUBLIC_WEB_URL ?? DEFAULT_WEB_URL).replace(/\/$/, '')
}

/** Same-site paths only (e.g. back to a challenge link after logging in). */
export function safeNext(next?: string): string {
  return next && /^\/(?![/\\])/.test(next) ? next : '/'
}
