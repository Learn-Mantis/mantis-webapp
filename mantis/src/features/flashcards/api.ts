import { supabase, timeZone } from '@/lib/supabase';
import { DEFAULT_CONFIG, type CardState, type Rating, type SchedConfig, type SchedState } from './scheduler';

/** Data access for flashcards. Content and progress live in Supabase (0006_flashcards.sql). */

export interface DeckRow {
  id: string;
  parent_id: string | null;
  title: string;
  /** The deck's real name when you renamed a shared deck for yourself. */
  original_title?: string;
  description: string | null;
  subject: string | null;
  kind: 'normal' | 'mistakes';
  is_official: boolean;
  is_public: boolean;
  is_mine: boolean;
  is_saved: boolean;
  card_count: number;
  position: number;
  new_count: number;
  learn_count: number;
  review_count: number;
  new_done: number;
  review_done: number;
}

export interface StudyCard {
  id: string;
  deck_id: string;
  front: string;
  back: string;
  front_html: string | null;
  back_html: string | null;
  css: string | null;
  explanation: string | null;
  clinical_pearl: string | null;
  mnemonic: string | null;
  subject: string | null;
  tags: string[];
  review: {
    state: CardState;
    step: number;
    ease: number;
    interval_days: number;
    due_at: string;
    lapses: number;
    reps: number;
  } | null;
}

export interface CardRow {
  id: string;
  deck_id: string;
  front: string;
  back: string;
  explanation: string | null;
  clinical_pearl: string | null;
  mnemonic: string | null;
  subject: string | null;
  front_html: string | null;
  position: number;
}

export interface Stats {
  today: { reviews: number; new: number; again: number; time_ms: number; xp: number };
  streak: number;
  total_reviews: number;
  total_xp: number;
  study_days: number;
  retention: number | null;
  by_day: { date: string; reviews: number; again: number; xp: number }[];
  forecast: { day: number; due: number }[];
  counts: { total: number; new: number; learning: number; young: number; mature: number; suspended: number };
}

export interface CatalogDeck {
  id: string;
  title: string;
  description: string | null;
  subject: string | null;
  card_count: number;
  is_official: boolean;
}

function fail(error: { message: string } | null): asserts error is null {
  if (error) throw new Error(error.message);
}

async function uid(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('not_signed_in');
  return id;
}

// ── Settings ────────────────────────────────────────────────────────────────

interface SettingsRow {
  new_per_day: number;
  reviews_per_day: number;
  learn_steps: number[];
  relearn_steps: number[];
  graduating_interval: number;
  easy_interval: number;
  starting_ease: number;
  easy_bonus: number;
  hard_interval: number;
  interval_modifier: number;
  max_interval: number;
  new_order: string;
  day_start_hour: number;
}

function toConfig(r: SettingsRow | null): SchedConfig {
  if (!r) return DEFAULT_CONFIG;
  return {
    newPerDay: r.new_per_day,
    reviewsPerDay: r.reviews_per_day,
    learnSteps: r.learn_steps ?? [],
    relearnSteps: r.relearn_steps ?? [],
    graduatingInterval: r.graduating_interval,
    easyInterval: r.easy_interval,
    startingEase: Number(r.starting_ease),
    easyBonus: Number(r.easy_bonus),
    hardInterval: Number(r.hard_interval),
    intervalModifier: Number(r.interval_modifier),
    maxInterval: r.max_interval,
    newOrder: r.new_order === 'random' ? 'random' : 'sequential',
    dayStartHour: r.day_start_hour,
  };
}

/** Creates settings on first run (and adds the official decks to the library). */
export async function bootstrap(): Promise<SchedConfig> {
  const { data, error } = await supabase.rpc('fc_bootstrap');
  fail(error);
  return toConfig(data as SettingsRow);
}

export async function saveSettings(cfg: SchedConfig): Promise<void> {
  const { error } = await supabase.from('flashcard_settings').upsert({
    user_id: await uid(),
    new_per_day: cfg.newPerDay,
    reviews_per_day: cfg.reviewsPerDay,
    learn_steps: cfg.learnSteps,
    relearn_steps: cfg.relearnSteps,
    graduating_interval: cfg.graduatingInterval,
    easy_interval: cfg.easyInterval,
    starting_ease: cfg.startingEase,
    easy_bonus: cfg.easyBonus,
    hard_interval: cfg.hardInterval,
    interval_modifier: cfg.intervalModifier,
    max_interval: cfg.maxInterval,
    new_order: cfg.newOrder,
    day_start_hour: cfg.dayStartHour,
    updated_at: new Date().toISOString(),
  });
  fail(error);
}

// ── Decks ───────────────────────────────────────────────────────────────────

export async function deckOverview(): Promise<DeckRow[]> {
  const { data, error } = await supabase.rpc('fc_deck_overview', { p_tz: timeZone() });
  fail(error);
  return (data as DeckRow[]) ?? [];
}

export interface DeckNode {
  deck: DeckRow;
  depth: number;
  children: DeckNode[];
  /** Whole subtree, with today's limits applied (what Anki shows). */
  due: { new: number; learn: number; review: number };
  cards: number;
}

/** Nests decks and rolls counts up the tree, applying the daily limits per deck. */
export function buildDeckTree(rows: DeckRow[], cfg: SchedConfig): DeckNode[] {
  const byParent = new Map<string | null, DeckRow[]>();
  const ids = new Set(rows.map((r) => r.id));
  for (const r of rows) {
    const key = r.parent_id && ids.has(r.parent_id) ? r.parent_id : null;
    byParent.set(key, [...(byParent.get(key) ?? []), r]);
  }
  const build = (deck: DeckRow, depth: number): DeckNode & { raw: Raw } => {
    const kids = (byParent.get(deck.id) ?? []).map((d) => build(d, depth + 1));
    const raw = kids.reduce(
      (a, k) => ({
        n: a.n + k.raw.n,
        l: a.l + k.raw.l,
        r: a.r + k.raw.r,
        nd: a.nd + k.raw.nd,
        rd: a.rd + k.raw.rd,
        c: a.c + k.raw.c,
      }),
      { n: deck.new_count, l: deck.learn_count, r: deck.review_count, nd: deck.new_done, rd: deck.review_done, c: deck.card_count },
    );
    return {
      deck,
      depth,
      children: kids,
      raw,
      cards: raw.c,
      due: {
        new: Math.min(raw.n, Math.max(0, cfg.newPerDay - raw.nd)),
        learn: raw.l,
        review: Math.min(raw.r, Math.max(0, cfg.reviewsPerDay - raw.rd)),
      },
    };
  };
  return (byParent.get(null) ?? []).map((d) => build(d, 0));
}
type Raw = { n: number; l: number; r: number; nd: number; rd: number; c: number };

/** Depth-first list of a tree (for rendering nested decks as rows). */
export function flattenTree(nodes: DeckNode[]): DeckNode[] {
  return nodes.flatMap((n) => [n, ...flattenTree(n.children)]);
}

export async function catalog(): Promise<CatalogDeck[]> {
  const { data, error } = await supabase
    .from('decks')
    .select('id, title, description, subject, card_count, is_official')
    .or('is_official.eq.true,is_public.eq.true')
    .is('parent_id', null)
    .order('title');
  fail(error);
  return (data as CatalogDeck[]) ?? [];
}

export async function saveDeck(deckId: string) {
  const { error } = await supabase.from('deck_saves').upsert({ user_id: await uid(), deck_id: deckId });
  fail(error);
}

export async function removeDeck(deckId: string) {
  const { error } = await supabase.from('deck_saves').delete().eq('user_id', await uid()).eq('deck_id', deckId);
  fail(error);
}

export async function createDeck(input: {
  title: string;
  subject: string | null;
  description?: string;
  kind?: 'normal' | 'mistakes';
  parentId?: string | null;
}) {
  const { data, error } = await supabase
    .from('decks')
    .insert({
      owner_user_id: await uid(),
      title: input.title.trim(),
      subject: input.subject,
      description: input.description?.trim() || null,
      kind: input.kind ?? 'normal',
      parent_id: input.parentId ?? null,
    })
    .select('id')
    .single();
  fail(error);
  return data.id as string;
}

/** Your decks are renamed for everyone; shared decks only for you. */
export async function renameDeck(deck: DeckRow, title: string) {
  const t = title.trim();
  if (!t) throw new Error('Give the deck a name');
  const { error } = deck.is_mine
    ? await supabase.from('decks').update({ title: t, updated_at: new Date().toISOString() }).eq('id', deck.id)
    : await supabase
        .from('deck_saves')
        .update({ title_override: t === deck.original_title ? null : t })
        .eq('user_id', await uid())
        .eq('deck_id', deck.id);
  fail(error);
}

/** Moves a deck into one of your folders (null = top level). */
export async function moveDeck(deck: DeckRow, folderId: string | null) {
  const { error } = deck.is_mine
    ? await supabase.from('decks').update({ parent_id: folderId }).eq('id', deck.id)
    : await supabase.from('deck_saves').update({ folder_id: folderId }).eq('user_id', await uid()).eq('deck_id', deck.id);
  if (error?.message.includes('deck_cycle')) throw new Error('A deck can’t go inside itself');
  fail(error);
}

/** Lets friends find your deck under Browse decks. */
export async function setDeckPublic(deckId: string, isPublic: boolean) {
  const { error } = await supabase.from('decks').update({ is_public: isPublic }).eq('id', deckId);
  fail(error);
}

export async function deleteDeck(deckId: string) {
  const { error } = await supabase.from('decks').delete().eq('id', deckId);
  fail(error);
}

/** The person's own Mistake notebook deck, created on first use. */
export async function mistakeDeckId(): Promise<string> {
  const me = await uid();
  const { data } = await supabase.from('decks').select('id').eq('owner_user_id', me).eq('kind', 'mistakes').limit(1);
  if (data?.length) return data[0].id as string;
  return createDeck({ title: 'Mistake notebook', subject: 'medicine', kind: 'mistakes', description: 'Questions you got wrong.' });
}

// ── Cards ───────────────────────────────────────────────────────────────────

export interface CardInput {
  front: string;
  back: string;
  explanation?: string;
  clinicalPearl?: string;
  mnemonic?: string;
  subject?: string;
}

export async function addCards(deckId: string, cards: CardInput[]) {
  const { count } = await supabase.from('cards').select('id', { count: 'exact', head: true }).eq('deck_id', deckId);
  const start = count ?? 0;
  for (let i = 0; i < cards.length; i += 500) {
    const { error } = await supabase.from('cards').insert(
      cards.slice(i, i + 500).map((c, j) => ({
        deck_id: deckId,
        front: c.front.trim(),
        back: c.back.trim(),
        explanation: c.explanation?.trim() || null,
        clinical_pearl: c.clinicalPearl?.trim() || null,
        mnemonic: c.mnemonic?.trim() || null,
        subject: c.subject ?? null,
        position: start + i + j,
      })),
    );
    fail(error);
  }
}

/** Bulk insert from the importer (keeps Anki HTML and tags). */
export async function importCards(
  deckId: string,
  subject: string,
  cards: { front: string; back: string; front_html: string | null; back_html: string | null; tags: string[] }[],
  onProgress?: (done: number) => void,
) {
  for (let i = 0; i < cards.length; i += 500) {
    const { error } = await supabase.from('cards').insert(
      cards.slice(i, i + 500).map((c, j) => ({
        deck_id: deckId,
        front: c.front || '(image)',
        back: c.back || '(image)',
        front_html: c.front_html,
        back_html: c.back_html,
        tags: c.tags,
        subject,
        position: i + j,
      })),
    );
    fail(error);
    onProgress?.(Math.min(cards.length, i + 500));
  }
}

export async function updateCard(id: string, c: CardInput) {
  const { error } = await supabase
    .from('cards')
    .update({
      front: c.front.trim(),
      back: c.back.trim(),
      explanation: c.explanation?.trim() || null,
      clinical_pearl: c.clinicalPearl?.trim() || null,
      mnemonic: c.mnemonic?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  fail(error);
}

export async function deleteCard(id: string) {
  const { error } = await supabase.from('cards').delete().eq('id', id);
  fail(error);
}

export async function listCards(deckId: string, search = '', page = 0, pageSize = 50): Promise<CardRow[]> {
  let q = supabase
    .from('cards')
    .select('id, deck_id, front, back, explanation, clinical_pearl, mnemonic, subject, front_html, position')
    .eq('deck_id', deckId)
    .order('position')
    .range(page * pageSize, page * pageSize + pageSize - 1);
  if (search.trim()) q = q.or(`front.ilike.%${search.trim()}%,back.ilike.%${search.trim()}%`);
  const { data, error } = await q;
  fail(error);
  return (data as CardRow[]) ?? [];
}

export async function addMistake(m: { question: string; answer: string; explanation?: string; subject?: string }) {
  const deck = await mistakeDeckId();
  await addCards(deck, [{ front: m.question, back: m.answer, explanation: m.explanation, subject: m.subject }]);
}

// ── Study ───────────────────────────────────────────────────────────────────

export async function studyQueue(
  /** null = everything due in the library. */
  deckId: string | null,
  limits: { newLimit: number; reviewLimit: number },
  mode: 'due' | 'all' = 'due',
): Promise<StudyCard[]> {
  const { data, error } = await supabase.rpc('fc_study_queue', {
    p_deck: deckId,
    p_tz: timeZone(),
    p_new_limit: limits.newLimit,
    p_review_limit: limits.reviewLimit,
    p_mode: mode,
  });
  fail(error);
  return (data as StudyCard[]) ?? [];
}

export function toSchedState(card: StudyCard): SchedState | null {
  const r = card.review;
  if (!r) return null;
  return {
    state: r.state,
    step: r.step,
    ease: Number(r.ease),
    intervalDays: r.interval_days,
    dueAt: r.due_at,
    lapses: r.lapses,
    reps: r.reps,
    repetitions: 0,
  };
}

export async function recordAnswer(input: {
  cardId: string;
  rating: Rating;
  prev: SchedState | null;
  next: SchedState;
  timeMs: number;
  at: Date;
}) {
  const { error } = await supabase.rpc('fc_answer', {
    p: {
      card_id: input.cardId,
      rating: input.rating,
      prev_state: input.prev?.state ?? 'new',
      last_interval_days: input.prev?.intervalDays ?? 0,
      state: input.next.state,
      step: input.next.step,
      ease: input.next.ease,
      interval_days: input.next.intervalDays,
      repetitions: input.next.repetitions,
      due_at: input.next.dueAt,
      lapses: input.next.lapses,
      reps: input.next.reps,
      time_ms: Math.round(input.timeMs),
      reviewed_at: input.at.toISOString(),
    },
  });
  fail(error);
}

/** Suspend / unsuspend a card for this person (Anki "Suspend"). */
export async function setSuspended(cardId: string, suspended: boolean) {
  const me = await uid();
  const { data } = await supabase.from('card_reviews').select('card_id').eq('user_id', me).eq('card_id', cardId).limit(1);
  const { error } = data?.length
    ? await supabase.from('card_reviews').update({ suspended }).eq('user_id', me).eq('card_id', cardId)
    : await supabase.from('card_reviews').insert({ user_id: me, card_id: cardId, state: 'new', suspended });
  fail(error);
}

/** Bury until tomorrow's study day (Anki "Bury"). */
export async function buryCard(cardId: string, until: Date) {
  const me = await uid();
  const { error } = await supabase
    .from('card_reviews')
    .update({ buried_until: until.toISOString() })
    .eq('user_id', me)
    .eq('card_id', cardId);
  fail(error);
}

/** Forget a deck's progress (cards become new again). */
export async function resetDeckProgress(deckId: string) {
  const me = await uid();
  const { data: cards, error: e1 } = await supabase.from('cards').select('id').eq('deck_id', deckId);
  fail(e1);
  const ids = (cards ?? []).map((c) => c.id as string);
  for (let i = 0; i < ids.length; i += 300) {
    const { error } = await supabase.from('card_reviews').delete().eq('user_id', me).in('card_id', ids.slice(i, i + 300));
    fail(error);
  }
}

export async function stats(): Promise<Stats> {
  const { data, error } = await supabase.rpc('fc_stats', { p_tz: timeZone() });
  fail(error);
  return data as Stats;
}

// ── Analytics ───────────────────────────────────────────────────────────────

export interface Analytics {
  since: string;
  bucket_days: number;
  summary: { reviews: number; days_studied: number; days_in_period: number; time_ms: number; xp: number; again: number; introduced: number; avg_seconds: number };
  streak: { current: number; longest: number; total_days: number };
  total_xp: number;
  total_reviews: number;
  history: { date: string; learn: number; young: number; mature: number; relearn: number; again: number; time_ms: number; introduced: number }[];
  calendar: { date: string; reviews: number }[];
  buttons: Partial<Record<'learn' | 'young' | 'mature' | 'relearn', Record<'1' | '2' | '3' | '4', number>>>;
  hours: { hour: number; reviews: number; correct: number }[];
  weekdays: { dow: number; reviews: number; correct: number }[];
  retention: { window: 'today' | 'yesterday' | 'week' | 'month' | 'year'; young_pass: number; young_total: number; mature_pass: number; mature_total: number }[];
  counts: { total: number; new: number; learning: number; relearning: number; young: number; mature: number; suspended: number; buried: number; leeches: number };
  intervals: { label: string; cards: number }[];
  ease: { ease: number; cards: number }[];
  averages: { ease: number | null; interval: number | null; longest_interval: number; reps_per_card: number | null };
  forecast: { day: number; due: number }[];
  overdue: number;
  hardest: { id: string; front: string; lapses: number; ease: number; reps: number; deck_id: string; deck: string }[];
  decks: { id: string; cards: number; new: number; young: number; mature: number; suspended: number; reviews: number; time_ms: number; review_pass: number; review_total: number }[];
}

/** Everything for the Stats screen. days: 30, 90, 365 or 0 (all time). deckId null = whole library. */
export async function analytics(deckId: string | null, days: number): Promise<Analytics> {
  const { data, error } = await supabase.rpc('fc_analytics', { p_tz: timeZone(), p_deck: deckId, p_days: days });
  fail(error);
  return data as Analytics;
}
