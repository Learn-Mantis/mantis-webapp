import type { User } from '@supabase/supabase-js';
import * as WebBrowser from 'expo-web-browser';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { webUrl } from '@/lib/site';
import { remembersLogin } from '@/lib/auth-storage';
import { storedUser, supabase, supabaseConfigured } from '@/lib/supabase';
import { flushOutbox } from '@/features/flashcards/outbox';
import { mergeStoredGuest } from './guest';

/**
 * Visitors have no session until they start something (a battle, a deck): then
 * `ensurePlayer()` gives them a guest one. Signing up or logging in moves the
 * guest's progress into the account.
 */

interface SessionValue {
  /** Any session, guest included. */
  sessionUser: User | null;
  /** A real (non-guest) account. */
  user: User | null;
  isGuest: boolean;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signUp: (email: string, password: string, meta: Record<string, unknown>) => Promise<{ needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  /** Bumps when a guest's progress lands in the account, so screens refetch. */
  epoch: number;
  /** One-off message after a merge ("Your guest battles are now…"). */
  notice: string | null;
  clearNotice: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [sessionUser, setSessionUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [epoch, setEpoch] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const merging = useRef(false);

  useEffect(() => {
    if (!supabaseConfigured) return;
    let settled = false;
    // Offline with an expired login: still the same person, just unable to renew it yet.
    const showSaved = () =>
      storedUser().then((saved) => {
        if (saved) setSessionUser((cur) => cur ?? saved);
        setLoading(false);
      });
    // Renewing can hang for half a minute on a dead connection.
    const slow = setTimeout(() => !settled && showSaved(), 3000);
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      const next = session?.user ?? null;
      if (event === 'INITIAL_SESSION' && !next) {
        settled = true;
        showSaved();
        return;
      }
      settled = true;
      setSessionUser(next);
      if (event === 'INITIAL_SESSION') setLoading(false);
      if (event === 'SIGNED_IN' && next && !next.is_anonymous && !remembersLogin()) {
        setNotice('This browser isn’t saving your login, so you’ll need to log in again next time. Try Chrome or Edge outside private mode.');
      }
      if (next && !next.is_anonymous && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && !merging.current) {
        merging.current = true;
        // Supabase advises not awaiting other calls inside this callback.
        setTimeout(() => {
          mergeStoredGuest()
            .then(({ merged, ratingAdopted }) => {
              if (!merged) return;
              setEpoch((e) => e + 1);
              setNotice(ratingAdopted ? 'Your guest progress and rating are now on your account.' : 'Your guest progress is now on your account.');
            })
            .finally(() => {
              merging.current = false;
            });
        }, 0);
      }
    });
    return () => {
      clearTimeout(slow);
      sub.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    await flushOutbox().catch(() => 0);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (Platform.OS === 'web') {
      const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${webUrl()}/auth/callback` } });
      if (error) throw error;
      return;
    }
    const redirectTo = 'mantis://auth/callback';
    const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
    if (error) throw error;
    const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (res.type !== 'success') return;
    const params = new URLSearchParams(res.url.split('#')[1] ?? res.url.split('?')[1] ?? '');
    const access_token = params.get('access_token');
    const refresh_token = params.get('refresh_token');
    if (!access_token || !refresh_token) throw new Error(params.get('error_description') ?? 'Google sign-in didn’t finish');
    const { error: e2 } = await supabase.auth.setSession({ access_token, refresh_token });
    if (e2) throw e2;
  }, []);

  const signUp = useCallback(async (email: string, password: string, meta: Record<string, unknown>) => {
    await flushOutbox().catch(() => 0);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: meta, emailRedirectTo: `${webUrl()}/auth/callback` },
    });
    if (error) throw error;
    return { needsConfirmation: !data.session };
  }, []);

  const signOut = useCallback(async () => {
    // Local scope: logs out this device even when offline.
    await supabase.auth.signOut({ scope: 'local' });
  }, []);

  const isGuest = Boolean(sessionUser?.is_anonymous);
  return (
    <SessionContext.Provider
      value={{
        sessionUser,
        user: sessionUser && !isGuest ? sessionUser : null,
        isGuest,
        loading,
        signIn,
        signInWithGoogle,
        signUp,
        signOut,
        epoch,
        notice,
        clearNotice: useCallback(() => setNotice(null), []),
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used within SessionProvider');
  return ctx;
}

export function displayName(user: User | null): string {
  if (!user) return 'Guest';
  const meta = user.user_metadata as { full_name?: string; name?: string } | undefined;
  return meta?.full_name || meta?.name || user.email?.split('@')[0] || 'Student';
}

let googleCheck: Promise<boolean> | null = null;
/** Whether Google sign-in is switched on in Supabase (so we never show a dead button). */
export function useGoogleEnabled(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!supabaseConfigured) return;
    googleCheck ??= fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY! },
    })
      .then((r) => r.json())
      .then((s: { external?: { google?: boolean } }) => Boolean(s.external?.google))
      .catch(() => false);
    let alive = true;
    googleCheck.then((v) => alive && setOn(v));
    return () => {
      alive = false;
    };
  }, []);
  return on;
}
