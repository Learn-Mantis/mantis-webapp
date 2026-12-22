import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { storedUserId, supabase } from '@/lib/supabase';
import type { CardQuery, CardRow, DeckRow, Stats, StudyCard } from './api';
import { typeOf, type CardType } from './card-types';
import { MEDIA_URL, readJson, removeJson, removeMedia, saveMedia, writeJson } from './offline-files';
import type { SchedConfig, SchedState } from './scheduler';

/**
 * Decks kept on this device. A download holds the cards and their images (one
 * copy per device) and each person's progress on them. Without a connection the
 * library, study queue and card list are built from here; answers wait in the
 * outbox, and are applied here at once so the queue stays right.
 */

type Review = NonNullable<StudyCard['review']> & { suspended: boolean; buried_until: string | null };
type Reviews = Record<string, Review>;
type SavedCard = Omit<StudyCard, 'review'> & { type: CardType; position: number };
interface SavedDeck {
  at: string;
  cards: number;
  bytes: number;
  media: string[];
}
type Index = Record<string, SavedDeck>;
export interface DownloadJob {
  ids: string[];
  done: number;
  total: number;
}

// ── What's on this device, shared with the screens ──────────────────────────

let index: Index = {};
let job: DownloadJob | null = null;
let snapshot: { index: Index; job: DownloadJob | null } = { index, job: null };
const listeners = new Set<() => void>();
function publish() {
  snapshot = { index, job };
  listeners.forEach((l) => l());
}
const opened: Promise<void> = readJson<Index>('index').then((v) => {
  index = v ?? {};
  publish();
});
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** Downloaded decks, and the download that's running. */
export const useDownloads = () => useSyncExternalStore(subscribe, () => snapshot, () => snapshot);

// ── Progress ────────────────────────────────────────────────────────────────

const reviewsKey = (uid: string, deckId: string) => `reviews-${uid}-${deckId}`;
let chain: Promise<unknown> = Promise.resolve();
/** One change to saved progress at a time. */
function locked<R>(fn: () => Promise<R>): Promise<R> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}
/** Cards answered here lately: a sync that started earlier must not undo them. */
const answered = new Map<string, number>();
let syncedAt = 0;
/** Progress changed on the server (reset, suspend): sync at the next refresh. */
export const progressChanged = () => {
  syncedAt = 0;
};

export async function applyAnswer(deckId: string, cardId: string, next: SchedState): Promise<void> {
  answered.set(cardId, Date.now());
  await opened;
  const uid = await storedUserId();
  if (!uid || !index[deckId]) return;
  await locked(async () => {
    const all = (await readJson<Reviews>(reviewsKey(uid, deckId))) ?? {};
    all[cardId] = {
      state: next.state,
      step: next.step,
      ease: next.ease,
      interval_days: next.intervalDays,
      due_at: next.dueAt,
      lapses: next.lapses,
      reps: next.reps,
      suspended: all[cardId]?.suspended ?? false,
      buried_until: null,
    };
    await writeJson(reviewsKey(uid, deckId), all);
  });
}

/** Brings this person's progress on downloaded decks up to date. `unsent`: cards whose answers are still waiting here. */
export async function syncProgress(unsent: Set<string>, only?: string[]): Promise<void> {
  await opened;
  const uid = await storedUserId();
  const ids = only ?? Object.keys(index);
  if (!uid || !ids.length || (!only && Date.now() - syncedAt < 5 * 60_000)) return;
  const started = Date.now();
  if (!only) syncedAt = started;
  try {
    const fresh: Record<string, Reviews> = Object.fromEntries(ids.map((id) => [id, {}]));
    for (let i = 0; i < ids.length; i += 50) {
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from('card_reviews')
          .select('card_id, state, step, ease, interval_days, due_at, lapses, reps, suspended, buried_until, cards!inner(deck_id)')
          .eq('user_id', uid)
          .in('cards.deck_id', ids.slice(i, i + 50))
          .order('card_id')
          .range(from, from + 999);
        if (error) throw new Error(error.message);
        for (const { card_id, cards, ...r } of data as unknown as (Review & { card_id: string; cards: { deck_id: string } })[]) fresh[cards.deck_id][card_id] = r;
        if (data.length < 1000) break;
      }
    }
    await locked(async () => {
      for (const id of ids) {
        const here = (await readJson<Reviews>(reviewsKey(uid, id))) ?? {};
        for (const card of Object.keys(here)) {
          if (unsent.has(card) || (answered.get(card) ?? 0) > started - 30_000) fresh[id][card] = here[card];
        }
        await writeJson(reviewsKey(uid, id), fresh[id]);
      }
    });
  } catch (e) {
    if (!only) syncedAt = 0;
    throw e;
  }
}

// ── Download / remove ───────────────────────────────────────────────────────

let cancelled = false;
export const cancelDownload = () => {
  cancelled = true;
};

async function fetchCards(deckId: string): Promise<SavedCard[]> {
  const out: SavedCard[] = [];
  for (;;) {
    const { data, error } = await supabase
      .from('cards')
      .select('id, deck_id, front, back, front_html, back_html, explanation, clinical_pearl, mnemonic, subject, tags, position, note_types(css, name, kind)')
      .eq('deck_id', deckId)
      .order('position')
      .order('id')
      .range(out.length, out.length + 499);
    if (error) throw new Error(error.message);
    for (const { note_types: n, ...c } of data as unknown as (Omit<SavedCard, 'css' | 'type'> & { note_types: { css: string; name: string; kind: string } | null })[]) {
      out.push({ ...c, css: n?.css ?? null, type: n ? typeOf(n) : 'basic' });
    }
    if (data.length < 500) return out;
  }
}

/** Saves decks for offline study. Stops cleanly if cancelled; finished decks are kept. */
export async function downloadDecks(decks: { id: string; cards: number }[]): Promise<{ cancelled: boolean; missing: number }> {
  if (job) throw new Error('Another download is running. Wait for it to finish.');
  cancelled = false;
  let missing = 0;
  // Progress runs over cards; a deck's share moves as its images arrive.
  const total = decks.reduce((a, d) => a + d.cards, 0);
  let before = 0;
  const show = (done: number) => {
    job = { ids: decks.map((d) => d.id), done, total };
    publish();
  };
  show(0);
  try {
    await opened;
    for (const d of decks) {
      if (cancelled) break;
      const cards = await fetchCards(d.id);
      const media = [...new Set(cards.flatMap((c) => `${c.front_html ?? ''}${c.back_html ?? ''}${c.css ?? ''}`.match(MEDIA_URL) ?? []))];
      const todo = [...media];
      let bytes = JSON.stringify(cards).length;
      let got = 0;
      const worker = async () => {
        for (let url = todo.pop(); url && !cancelled; url = todo.pop()) {
          try {
            bytes += await saveMedia(url).catch(() => saveMedia(url!));
          } catch (e) {
            // A picture that no longer exists shouldn't stop the deck; a lost connection or full disk should.
            if (!/missing 4|status.{0,12}4\d\d/i.test(e instanceof Error ? e.message : '')) {
              todo.length = 0;
              throw e;
            }
            missing++;
          }
          got++;
          if (got % 5 === 0) show(before + Math.floor((d.cards * got) / media.length));
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));
      if (cancelled) break;
      await writeJson(`cards-${d.id}`, cards);
      await syncProgress(new Set(), [d.id]);
      index = { ...index, [d.id]: { at: new Date().toISOString(), cards: cards.length, bytes, media } };
      await writeJson('index', index);
      before += d.cards;
      show(before);
    }
    return { cancelled, missing };
  } finally {
    job = null;
    publish();
  }
}

export async function removeDownloads(deckIds: string[]): Promise<void> {
  await opened;
  const gone = deckIds.filter((id) => index[id]);
  if (!gone.length) return;
  const media = gone.flatMap((id) => index[id].media);
  const rest = Object.fromEntries(Object.entries(index).filter(([id]) => !gone.includes(id)));
  const needed = new Set(Object.values(rest).flatMap((d) => d.media));
  index = rest;
  await writeJson('index', index);
  publish();
  const uid = await storedUserId();
  for (const id of gone) {
    await removeJson(`cards-${id}`);
    if (uid) await removeJson(reviewsKey(uid, id));
  }
  await removeMedia(media.filter((u) => !needed.has(u)));
}

// ── Reading without a connection ────────────────────────────────────────────

async function load(deckIds: string[]): Promise<{ card: SavedCard; review: Review | null }[]> {
  await opened;
  const uid = await storedUserId();
  const lists = await Promise.all(
    deckIds
      .filter((id) => index[id])
      .map(async (id) => {
        const [cards, reviews] = await Promise.all([readJson<SavedCard[]>(`cards-${id}`), uid ? readJson<Reviews>(reviewsKey(uid, id)) : null]);
        return (cards ?? []).map((card) => ({ card, review: reviews?.[card.id] ?? null }));
      }),
  );
  return lists.flat().sort((a, b) => a.card.position - b.card.position || (a.card.id < b.card.id ? -1 : 1));
}

const isNew = (r: Review | null) => !r || (r.state === 'new' && !r.suspended);
const isLearning = (r: Review | null, dayEnd: number) => !!r && !r.suspended && (r.state === 'learning' || r.state === 'relearning') && Date.parse(r.due_at) < dayEnd;
const isDue = (r: Review | null, dayEnd: number) => !!r && !r.suspended && r.state === 'review' && Date.parse(r.due_at) < dayEnd && !(r.buried_until && Date.parse(r.buried_until) > Date.now());
const toStudy = ({ card, review }: { card: SavedCard; review: Review | null }): StudyCard => ({ ...card, review });

function shuffled<V>(list: V[]): V[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Today's cards from downloaded decks, in the server's order (fc_study_queue). Null: nothing here is downloaded. */
export async function offlineQueue(groups: { deckIds: string[]; newLimit: number; reviewLimit: number }[], opts: { dayEnd: Date; type: CardType | null; random: boolean }): Promise<StudyCard[] | null> {
  await opened;
  if (!groups.some((g) => g.deckIds.some((id) => index[id]))) return null;
  const end = opts.dayEnd.getTime();
  const out: StudyCard[] = [];
  for (const g of groups) {
    const all = (await load(g.deckIds)).filter((x) => !opts.type || x.card.type === opts.type);
    const byDue = (a: { review: Review | null }, b: { review: Review | null }) => Date.parse(a.review!.due_at) - Date.parse(b.review!.due_at);
    const fresh = all.filter((x) => isNew(x.review));
    out.push(
      ...all.filter((x) => isLearning(x.review, end)).sort(byDue).map(toStudy),
      ...all.filter((x) => isDue(x.review, end)).sort(byDue).slice(0, g.reviewLimit).map(toStudy),
      ...(opts.random ? shuffled(fresh) : fresh).slice(0, g.newLimit).map(toStudy),
    );
  }
  return out;
}

export async function offlinePractice(deckIds: string[], limit = 200): Promise<StudyCard[] | null> {
  await opened;
  if (!deckIds.some((id) => index[id])) return null;
  const all = (await load(deckIds)).filter((x) => !x.review?.suspended);
  return shuffled(all).slice(0, limit).map((x) => ({ ...x.card, review: null }));
}

/** The deck page's card list, with the same search, filters and sorting as listCards. */
export async function offlineCards(deckIds: string[], { search, type, status, sort = 'deck' }: CardQuery, page: number, size: number): Promise<CardRow[] | null> {
  await opened;
  if (!deckIds.some((id) => index[id])) return null;
  const term = search?.trim().toLowerCase();
  const list = (await load(deckIds)).filter(
    ({ card, review: r }) =>
      (!type || card.type === type) &&
      (!term || card.front.toLowerCase().includes(term) || card.back.toLowerCase().includes(term)) &&
      (!status ||
        (status === 'new' ? isNew(r) : status === 'suspended' ? !!r?.suspended : status === 'learning' ? !!r && !r.suspended && /learning/.test(r.state) : isDue(r, Date.now()))) &&
      (sort === 'deck' || (sort === 'forgotten' ? !!r?.lapses : !!r && r.state !== 'new')),
  );
  if (sort === 'forgotten') list.sort((a, b) => b.review!.lapses - a.review!.lapses);
  if (sort === 'soonest') list.sort((a, b) => Date.parse(a.review!.due_at) - Date.parse(b.review!.due_at));
  return list.slice(page * size, (page + 1) * size).map(({ card, review }) => ({ ...card, card_reviews: review ? [review] : [] }));
}

// ── The library as last seen ────────────────────────────────────────────────

const LIBRARY = 'mantis-library-v1:';
const CONFIG = 'mantis-config-v1:';
interface Library {
  at: number;
  rows: DeckRow[];
  stats: Stats | null;
}
export const saveLibrary = (uid: string, rows: DeckRow[], stats: Stats | null) => AsyncStorage.setItem(LIBRARY + uid, JSON.stringify({ at: Date.now(), rows, stats } satisfies Library));
export const saveConfig = (uid: string, cfg: SchedConfig) => AsyncStorage.setItem(CONFIG + uid, JSON.stringify(cfg));
export async function savedConfig(uid: string): Promise<SchedConfig | null> {
  try {
    return JSON.parse((await AsyncStorage.getItem(CONFIG + uid)) ?? 'null') as SchedConfig | null;
  } catch {
    return null;
  }
}

/** The library from the last visit, with downloaded decks' counts and today's unsent answers brought up to date. */
export async function savedLibrary(uid: string, day: { start: Date; end: Date }, unsent: { at: string; rating: number; timeMs: number }[]): Promise<{ rows: DeckRow[]; stats: Stats | null } | null> {
  await opened;
  let lib: Library | null = null;
  try {
    lib = JSON.parse((await AsyncStorage.getItem(LIBRARY + uid)) ?? 'null') as Library | null;
  } catch {
    // unreadable: same as none
  }
  if (!lib) return null;
  const start = day.start.getTime();
  const end = day.end.getTime();
  const oldDay = lib.at < start;
  const rows = await Promise.all(
    lib.rows.map(async (r) => {
      const row = oldDay ? { ...r, new_done: 0, review_done: 0 } : r;
      if (!index[r.id]) return row;
      const cards = await load([r.id]);
      return {
        ...row,
        new_count: cards.filter((x) => isNew(x.review)).length,
        learn_count: cards.filter((x) => isLearning(x.review, end)).length,
        review_count: cards.filter((x) => isDue(x.review, end)).length,
      };
    }),
  );
  const stats = lib.stats;
  if (stats) {
    const today = oldDay ? { reviews: 0, new: 0, again: 0, time_ms: 0, xp: 0 } : { ...stats.today };
    const days = [...stats.by_day];
    // by_day ends today: add the days since the last visit.
    for (let t = lib.at; t < start; t += 86_400_000) days.push({ date: new Date(Math.min(t + 86_400_000, end - 1)).toISOString().slice(0, 10), reviews: 0, again: 0, xp: 0 });
    for (const a of unsent) {
      if (Date.parse(a.at) < start) continue;
      today.reviews++;
      if (a.rating === 1) today.again++;
      today.time_ms += a.timeMs;
      today.xp += a.rating === 1 ? 5 : a.rating === 2 ? 10 : 15;
    }
    if (days.length) days[days.length - 1] = { ...days[days.length - 1], reviews: today.reviews, again: today.again, xp: today.xp };
    stats.today = today;
    stats.by_day = days;
  }
  return { rows, stats };
}

/** Gives up waiting after `ms` (a weak signal can hang for a long time). */
export function withDeadline<V>(p: Promise<V>, ms: number): Promise<V> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('No connection')), ms);
    p.then(resolve, reject).finally(() => clearTimeout(t));
  });
}

export function formatBytes(n: number): string {
  return n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0)} MB`;
}
