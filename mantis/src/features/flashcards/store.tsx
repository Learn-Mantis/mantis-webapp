import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSession } from '@/features/auth/session';
import { bootstrap, buildDeckTree, deckOverview, saveSettings, stats as fetchStats, type DeckNode, type DeckRow } from './api';
import { scheduleDailyReminders } from './reminders';
import { DEFAULT_CONFIG, type SchedConfig } from './scheduler';

/**
 * Shared flashcard state: the person's scheduler options and their library with
 * today's counts. Screens call `reload()` after studying or editing.
 */

interface FlashcardsValue {
  cfg: SchedConfig;
  rows: DeckRow[];
  tree: DeckNode[];
  ready: boolean;
  error: string | null;
  totals: { new: number; learn: number; review: number };
  reload: () => Promise<void>;
  updateConfig: (cfg: SchedConfig) => Promise<void>;
}

const FlashcardsContext = createContext<FlashcardsValue | null>(null);

export function FlashcardsProvider({ children }: { children: ReactNode }) {
  const { sessionUser, epoch } = useSession();
  const [cfg, setCfg] = useState<SchedConfig>(DEFAULT_CONFIG);
  const [rows, setRows] = useState<DeckRow[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const sessionKey = `${sessionUser?.id ?? ''}:${epoch}`;
  const ready = loadedKey === sessionKey;
  const [error, setError] = useState<string | null>(null);

  const tree = useMemo(() => buildDeckTree(rows, cfg), [rows, cfg]);
  const totals = useMemo(
    () =>
      tree.reduce(
        (a, n) => ({ new: a.new + n.due.new, learn: a.learn + n.due.learn, review: a.review + n.due.review }),
        { new: 0, learn: 0, review: 0 },
      ),
    [tree],
  );

  const reload = useCallback(async () => {
    try {
      const next = await deckOverview();
      setRows(next);
      setError(null);
      // Keep reminders' numbers current (no-op on web or when reminders are off).
      fetchStats()
        .then((s) => {
          const t = buildDeckTree(next, cfg);
          scheduleDailyReminders(s, t.reduce((a, n) => a + n.due.new, 0));
        })
        .catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load decks');
    }
  }, [cfg]);

  useEffect(() => {
    if (!sessionUser) return;
    let alive = true;
    const key = `${sessionUser.id}:${epoch}`;
    bootstrap()
      .then((c) => alive && setCfg(c))
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Could not load settings'))
      .finally(() => alive && deckOverview().then((r) => alive && setRows(r)).catch(() => {}).finally(() => alive && setLoadedKey(key)));
    return () => {
      alive = false;
    };
  }, [sessionUser?.id, epoch]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateConfig = useCallback(async (next: SchedConfig) => {
    await saveSettings(next);
    setCfg(next);
  }, []);

  return (
    <FlashcardsContext.Provider value={{ cfg, rows, tree, ready, error, totals, reload, updateConfig }}>
      {children}
    </FlashcardsContext.Provider>
  );
}

export function useFlashcards() {
  const ctx = useContext(FlashcardsContext);
  if (!ctx) throw new Error('useFlashcards must be used within FlashcardsProvider');
  return ctx;
}
