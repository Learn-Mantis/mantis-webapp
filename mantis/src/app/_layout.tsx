import { Geist_400Regular, Geist_500Medium, Geist_600SemiBold, useFonts } from '@expo-google-fonts/geist';
import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useChrome } from '@/components/layout/chrome';
import { Sidebar } from '@/components/layout/Sidebar';
import { ToastProvider, useToast } from '@/components/ui/toast';
import { ensurePlayer } from '@/features/auth/guest';
import { SessionProvider, useSession } from '@/features/auth/session';
import { FlashcardsProvider } from '@/features/flashcards/store';
import { useNotificationRouting } from '@/features/flashcards/use-notification-routing';
import { ThemeProvider, useTheme } from '@/lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

// Back from a deep link (reminder, shared link) lands on Home.
export const unstable_settings = { anchor: '(tabs)' };

/** Screens that need somewhere to save progress: visitors get a guest session. */
const NEEDS_SESSION = ['/flashcards', '/study', '/deck', '/stats', '/goals', '/import', '/flashcard-settings'];

function Shell() {
  const { c, theme } = useTheme();
  const toast = useToast();
  const { sidebar, pathname } = useChrome();
  const { loading, sessionUser, notice, clearNotice } = useSession();
  useNotificationRouting();

  const needsGuest = !loading && !sessionUser && NEEDS_SESSION.some((p) => pathname.startsWith(p));
  useEffect(() => {
    if (needsGuest) ensurePlayer().catch((e) => toast(e instanceof Error ? e.message : 'Could not start a guest session', 'error'));
  }, [needsGuest, toast]);

  useEffect(() => {
    if (!notice) return;
    toast(notice);
    clearNotice();
  }, [notice, clearNotice, toast]);

  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: c.app }}>
      <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
      {sidebar && <Sidebar pathname={pathname} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.app }, animation: 'slide_from_right' }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="study/[deckId]" options={{ animation: 'slide_from_bottom', gestureEnabled: false }} />
          <Stack.Screen name="battle/play/[id]" options={{ animation: 'fade', gestureEnabled: false }} />
        </Stack>
      </View>
    </View>
  );
}

export default function RootLayout() {
  const [loaded, fontError] = useFonts({ Geist_400Regular, Geist_500Medium, Geist_600SemiBold, GeistMono_500Medium });
  // A failed font download must not leave the app on a blank screen.
  const ready = loaded || Boolean(fontError);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <SessionProvider>
            <FlashcardsProvider>
              <ToastProvider>
                <Shell />
              </ToastProvider>
            </FlashcardsProvider>
          </SessionProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
