import AsyncStorage from '@react-native-async-storage/async-storage';
import type { User } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase, supabaseConfigured } from '@/lib/supabase';

/**
 * Everyone has a Supabase session: visitors get an anonymous guest session so
 * their flashcard progress is saved from the first card. The guest's merge
 * secret (from ensure_battle_profile) moves their progress, battles and rating
 * into the account after they sign up or log in.
 */

const MERGE_SECRET_KEY = 'mantis_guest_merge';

interface SessionValue {
  /** Any session, guest included. */
  sessionUser: User | null;
  /** A real (non-guest) account. */
  user: User | null;
  isGuest: boolean;
  loading: boolean;
  configured: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, meta: Record<string, unknown>) => Promise<{ needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  /** Bumps whenever the account changes or a guest is merged, so screens refetch. */
  epoch: number;
}

const SessionContext = createContext<SessionValue | null>(null);

async function startGuest() {
  const { error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  try {
    const { data } = await supabase.rpc('ensure_battle_profile');
    const secret = (data as { merge_secret?: string } | null)?.merge_secret;
    if (secret) await AsyncStorage.setItem(MERGE_SECRET_KEY, secret);
  } catch {
    // No battle backend: the guest's progress just won't carry over.
  }
}

async function mergeGuest(): Promise<boolean> {
  const secret = await AsyncStorage.getItem(MERGE_SECRET_KEY);
  if (!secret) return false;
  try {
    const { data } = await supabase.rpc('fc_merge_guest', { p_secret: secret });
    await supabase.rpc('merge_guest', { p_secret: secret });
    await AsyncStorage.removeItem(MERGE_SECRET_KEY);
    return Boolean((data as { merged?: boolean } | null)?.merged);
  } catch {
    return false; // keep the secret for a later try
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [sessionUser, setSessionUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [epoch, setEpoch] = useState(0);
  const starting = useRef(false);

  useEffect(() => {
    if (!supabaseConfigured) return;
    let alive = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session && !starting.current) {
        starting.current = true;
        try {
          await startGuest();
        } catch {
          // Anonymous sign-ins disabled: the person must log in to study.
        }
      }
      const { data: again } = await supabase.auth.getSession();
      if (alive) {
        setSessionUser(again.session?.user ?? null);
        setLoading(false);
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      const next = session?.user ?? null;
      setSessionUser((prev) => {
        if (prev?.id !== next?.id) setEpoch((e) => e + 1);
        return next;
      });
      if (next && !next.is_anonymous && event === 'SIGNED_IN') {
        // Supabase advises not awaiting other calls inside this callback.
        setTimeout(() => {
          mergeGuest().then((merged) => merged && setEpoch((e) => e + 1));
        }, 0);
      }
    });

    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  }, []);

  const signUp = useCallback(async (email: string, password: string, meta: Record<string, unknown>) => {
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: meta } });
    if (error) throw error;
    return { needsConfirmation: !data.session };
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    // Back to a fresh guest so flashcards keep working.
    try {
      await startGuest();
    } catch {
      setSessionUser(null);
    }
  }, []);

  const isGuest = Boolean(sessionUser?.is_anonymous);
  return (
    <SessionContext.Provider
      value={{
        sessionUser,
        user: sessionUser && !isGuest ? sessionUser : null,
        isGuest,
        loading,
        configured: supabaseConfigured,
        signIn,
        signUp,
        signOut,
        epoch,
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
