import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useSession } from '@/features/auth/session';
import { supabase } from '@/lib/supabase';
import { bootstrap, buildDeckTree, deckOverview, saveSettings, stats as fetchStats, type DeckNode, type DeckRow, type Stats } from './api';
import { flushOutbox } from './outbox';
import { goalProgress, parsePlan, PLAN_KEY, plannedDeck, weekdayIndex, type GoalProgress, type StudyPlan } from './plan';
import { scheduleDailyReminders } from './reminders';
import { DEFAULT_CONFIG, type SchedConfig } from './scheduler';

/**
 * Shared flashcard state: scheduler options, the library with today's counts,
 * stats, and the study plan. Screens call `reload()` after studying or editing.
 */
interface FlashcardsValue {
  cfg: SchedConfig;
  rows: DeckRow[];
  tree: DeckNode[];
  ready: boolean;
  error: string | null;
  totals: { new: number; learn: number; review: number };
  stats: Stats | null;
  plan: StudyPlan;
  goal: GoalProgress;
  /** Today's focus deck from the weekly schedule. */
  today: DeckNode | null;
  reload: () => Promise<void>;
  updateConfig: (cfg: SchedConfig) => Promise<void>;
  updatePlan: (plan: StudyPlan) => Promise<void>;
  /** Decks folded shut in the list. */
  collapsed: Set<string>;
  toggleCollapsed: (id: string) => void;
  setAllCollapsed: (collapsed: boolean) => void;
}

const FlashcardsContext = createContext<FlashcardsValue | null>(null);
const OPEN_KEY = 'mantis-open-decks-v1';
/** Guest's plan, carried over when they create an account. */
const PLAN_CACHE = 'mantis-plan-v1';

export function FlashcardsProvider({ children }: { children: ReactNode }) {
  const { sessionUser, isGuest, epoch } = useSession();
  const userId = sessionUser?.id ?? null;
  const [cfg, setCfg] = useState<SchedConfig>(DEFAULT_CONFIG);
  const [data, setData] = useState<{ key: string; rows: DeckRow[]; stats: Stats | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Set<string>>(new Set());

  const sessionKey = `${userId ?? ''}:${epoch}`;
  const keyRef = useRef(sessionKey);
  useEffect(() => {
    keyRef.current = sessionKey;
  }, [sessionKey]);
  // Never show one person's decks to the next.
  const mine = data?.key === sessionKey ? data : null;
  const rows = useMemo(() => mine?.rows ?? [], [mine]);
  const stats = mine?.stats ?? null;
  const ready = mine !== null;

  const tree = useMemo(() => buildDeckTree(rows, cfg), [rows, cfg]);
  const totals = useMemo(
    () =>
      tree.reduce((a, n) => ({ new: a.new + n.due.new, learn: a.learn + n.due.learn, review: a.review + n.due.review }), {
        new: 0,
        learn: 0,
        review: 0,
      }),
    [tree],
  );

  const metaPlan = sessionUser?.user_metadata?.[PLAN_KEY] as unknown;
  const plan = useMemo(() => parsePlan(metaPlan), [metaPlan]);
  const weekday = weekdayIndex(new Date(), cfg.dayStartHour);
  const goal = goalProgress(plan, stats, weekday);
  const today = useMemo(() => plannedDeck(plan, tree, weekday), [plan, tree, weekday]);

  const reload = useCallback(async () => {
    if (!userId) return;
    const key = sessionKey;
    try {
      await flushOutbox().catch(() => 0);
      const [next, s] = await Promise.all([deckOverview(), fetchStats().catch(() => null)]);
      if (keyRef.current !== key) return;
      setData((cur) => ({ key, rows: next, stats: s ?? (cur?.key === key ? cur.stats : null) }));
      setError(null);
    } catch (e) {
      if (keyRef.current === key) setError(e instanceof Error ? e.message : 'Could not load decks');
    }
  }, [userId, sessionKey]);

  // Sign-in, account switch, or guest merge: settings first (this also adds
  // newly published decks to the library), then the library.
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    (async () => {
      try {
        const c = await bootstrap();
        if (alive) setCfg(c);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Could not load settings');
      }
      if (alive) await reload();
    })();
    return () => {
      alive = false;
    };
  }, [userId, reload]);

  // Counts go stale overnight: refresh when the app comes back.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') reload();
    });
    return () => sub.remove();
  }, [reload]);

  // Carry a guest's plan into their new account.
  useEffect(() => {
    if (!userId) return;
    if (metaPlan) {
      if (isGuest) AsyncStorage.setItem(PLAN_CACHE, JSON.stringify(metaPlan)).catch(() => {});
      return;
    }
    if (isGuest) return;
    AsyncStorage.getItem(PLAN_CACHE)
      .then(async (raw) => {
        if (!raw) return;
        const { error: e } = await supabase.auth.updateUser({ data: { [PLAN_KEY]: parsePlan(JSON.parse(raw)) } });
        if (!e) await AsyncStorage.removeItem(PLAN_CACHE);
      })
      .catch(() => {});
  }, [userId, isGuest, metaPlan]);

  // Keep reminders' numbers and deck names current.
  useEffect(() => {
    if (stats) scheduleDailyReminders({ stats, plan, tree, newAvailable: totals.new, dayStartHour: cfg.dayStartHour }).catch(() => {});
  }, [stats, plan, tree, totals.new, cfg.dayStartHour]);

  useEffect(() => {
    AsyncStorage.getItem(OPEN_KEY)
      .then((v) => v && setOpened(new Set(JSON.parse(v) as string[])))
      .catch(() => {});
  }, []);
  const saveOpened = useCallback((next: Set<string>) => {
    setOpened(next);
    AsyncStorage.setItem(OPEN_KEY, JSON.stringify([...next])).catch(() => {});
  }, []);

  // Folders start closed; what someone opens stays open.
  const parents = useMemo(() => {
    const out: string[] = [];
    const walk = (n: DeckNode) => {
      if (n.children.length) out.push(n.deck.id);
      n.children.forEach(walk);
    };
    tree.forEach(walk);
    return out;
  }, [tree]);
  const collapsed = useMemo(() => new Set(parents.filter((id) => !opened.has(id))), [parents, opened]);
  const toggleCollapsed = useCallback(
    (id: string) => {
      const next = new Set(opened);
      if (!next.delete(id)) next.add(id);
      saveOpened(next);
    },
    [opened, saveOpened],
  );
  const setAllCollapsed = useCallback((shut: boolean) => saveOpened(new Set(shut ? [] : parents)), [saveOpened, parents]);

  const updateConfig = useCallback(async (next: SchedConfig) => {
    await saveSettings(next);
    setCfg(next);
  }, []);
  const updatePlan = useCallback(async (next: StudyPlan) => {
    const { error: e } = await supabase.auth.updateUser({ data: { [PLAN_KEY]: next } });
    if (e) throw e;
  }, []);

  return (
    <FlashcardsContext.Provider
      value={{ cfg, rows, tree, ready, error, totals, stats, plan, goal, today, reload, updateConfig, updatePlan, collapsed, toggleCollapsed, setAllCollapsed }}
    >
      {children}
    </FlashcardsContext.Provider>
  );
}

export function useFlashcards() {
  const ctx = useContext(FlashcardsContext);
  if (!ctx) throw new Error('useFlashcards must be used within FlashcardsProvider');
  return ctx;
}
