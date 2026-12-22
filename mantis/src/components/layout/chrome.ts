import { usePathname } from 'expo-router';
import { useWindowDimensions } from 'react-native';
import { useSession } from '@/features/auth/session';

/** Screens without navigation around them: battles, study sessions, auth, shared links. */
const FOCUS = ['/battle/play', '/study', '/login', '/signup', '/reset-password', '/onboarding', '/auth', '/c/'];

/** Which navigation to show: sidebar on wide screens, tab bar on phones, none in focus mode. */
export function useChrome() {
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const { sessionUser } = useSession();
  const landing = pathname === '/' && !sessionUser;
  const chrome = !landing && !FOCUS.some((p) => pathname.startsWith(p));
  const wide = width >= 1024;
  return { sidebar: chrome && wide, tabBar: chrome && !wide, pathname };
}
