import { typeFilter, type CardType } from './card-types';
import { supabase, timeZone } from '@/lib/supabase';
import { escapeHtml } from './html';
import { progressChanged } from './offline';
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
  back_html: string | null;
  position: number;
  /** The person's own scheduling row (none = never studied). */
  card_reviews?: { state: CardState; interval_days: number; due_at: string; lapses: number; suspended: boolean }[];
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
    limits: false, // kept with the plan in user metadata: see store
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
  /** Cards never studied, ignoring the daily limit. */
  unseen: number;
}

/**
 * Nests decks and rolls counts up the tree. Daily limits (if on) apply to the deck
 * you open: a folder's limit covers a sitting on the whole folder, and (Anki's
 * default) doesn't stop you opening another deck inside it.
 */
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
      unseen: raw.n,
      due: {
        new: cfg.limits ? Math.min(raw.n, Math.max(0, cfg.newPerDay - raw.nd)) : raw.n,
        learn: raw.l,
        review: cfg.limits ? Math.min(raw.r, Math.max(0, cfg.reviewsPerDay - raw.rd)) : raw.r,
      },
    };
  };
  return (byParent.get(null) ?? []).map((d) => build(d, 0));
}

/** How many new cards "Study more" adds once today's limit is used up (0: none left). */
export function moreNew(node: DeckNode, cfg: SchedConfig): number {
  return Math.min(node.unseen, cfg.newPerDay || 20);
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

/**
 * Lets friends find your deck under Browse decks. Sub-decks are switched too:
 * people can only read decks that are public themselves.
 */
export async function setDeckPublic(deckIds: string[], isPublic: boolean) {
  const { error } = await supabase.from('decks').update({ is_public: isPublic }).in('id', deckIds);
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

/** Images and audio in a card's HTML, kept when its text is edited. */
function mediaOf(html: string | null | undefined): string {
  return (html?.match(/<img\b[^>]*>|<audio\b[\s\S]*?<\/audio>/gi) ?? []).join('');
}

export async function updateCard(card: Pick<CardRow, 'id' | 'front' | 'back' | 'front_html' | 'back_html'>, c: CardInput) {
  const front = c.front.trim();
  const back = c.back.trim();
  // Imported cards are shown from their HTML: rebuild it from the new text, or
  // the edit would never be visible.
  let html = {};
  if (card.front_html && (front !== card.front.trim() || back !== card.back.trim())) {
    const frontMedia = mediaOf(card.front_html);
    const backMedia = mediaOf(card.back_html).replace(frontMedia, '');
    const front_html = `${escapeHtml(front)}${frontMedia && `<br>${frontMedia}`}`;
    html = { front_html, back_html: `${front_html}<hr id="answer">${escapeHtml(back)}${backMedia && `<br>${backMedia}`}` };
  }
  const { error } = await supabase
    .from('cards')
    .update({
      front,
      back,
      ...html,
      explanation: c.explanation?.trim() || null,
      clinical_pearl: c.clinicalPearl?.trim() || null,
      mnemonic: c.mnemonic?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', card.id);
  fail(error);
}

export async function deleteCard(id: string) {
  const { error } = await supabase.from('cards').delete().eq('id', id);
  fail(error);
}

/** Cards of one or more decks, with the person's own scheduling state. */
export type CardStatus = 'new' | 'learning' | 'due' | 'suspended';
export type CardSort = 'deck' | 'forgotten' | 'soonest';
export interface CardQuery {
  search?: string;
  type?: CardType | null;
  status?: CardStatus | null;
  /** 'forgotten' and 'soonest' list only cards already studied. */
  sort?: CardSort;
}
const CARD_FIELDS = 'id, deck_id, front, back, explanation, clinical_pearl, mnemonic, subject, front_html, back_html, position';
const REVIEW_FIELDS = 'state, interval_days, due_at, lapses, suspended';

export async function listCards(deckIds: string[], opts: CardQuery = {}, page = 0, pageSize = 50): Promise<CardRow[]> {
  const { type, status, sort = 'deck' } = opts;
  const range = [page * pageSize, page * pageSize + pageSize - 1] as const;
  const term = (opts.search ?? '').trim().replace(/[\\%_]/g, (m) => `\\${m}`).replace(/["\\]/g, (m) => `\\${m}`);
  // Quoted, so commas and brackets in the search text can't break the filter.
  const match = term ? `front.ilike."%${term}%",back.ilike."%${term}%"` : null;
  const ofType = type ? await typeFilter(type) : null;

  // Ordering by progress has to start from the person's own review rows.
  if (sort !== 'deck') {
    if (status === 'new') return []; // never studied: nothing to order by
    let q = supabase.from('card_reviews').select(`${REVIEW_FIELDS}, cards!inner(${CARD_FIELDS})`).eq('user_id', await uid()).in('cards.deck_id', deckIds);
    if (ofType) q = q.or(ofType, { referencedTable: 'cards' });
    if (match) q = q.or(match, { referencedTable: 'cards' });
    if (status === 'suspended') q = q.eq('suspended', true);
    if (status === 'learning') q = q.eq('suspended', false).in('state', ['learning', 'relearning']);
    if (status === 'due') q = q.eq('suspended', false).eq('state', 'review').lte('due_at', new Date().toISOString());
    q = sort === 'forgotten' ? q.gt('lapses', 0).order('lapses', { ascending: false }) : q.neq('state', 'new').order('due_at');
    const { data, error } = await q.order('card_id').range(...range);
    fail(error);
    return ((data ?? []) as unknown as (NonNullable<CardRow['card_reviews']>[number] & { cards: CardRow })[]).map(({ cards, ...r }) => ({ ...cards, card_reviews: [r] }));
  }

  const inner = status && status !== 'new' ? '!inner' : '';
  let q = supabase.from('cards').select(`${CARD_FIELDS}, card_reviews${inner}(${REVIEW_FIELDS})`).in('deck_id', deckIds);
  if (ofType) q = q.or(ofType);
  if (match) q = q.or(match);
  if (status === 'new') q = q.is('card_reviews', null);
  if (status === 'suspended') q = q.eq('card_reviews.suspended', true);
  if (status === 'learning') q = q.eq('card_reviews.suspended', false).in('card_reviews.state', ['learning', 'relearning']);
  if (status === 'due') q = q.eq('card_reviews.suspended', false).eq('card_reviews.state', 'review').lte('card_reviews.due_at', new Date().toISOString());
  const { data, error } = await q.order('position').order('id').range(...range);
  fail(error);
  return (data as unknown as CardRow[]) ?? [];
}

/** Today's cards of one type (e.g. only image occlusion), graded and scheduled as usual. */
export async function studyQueueOfType(deckIds: string[], type: CardType, limits: { newLimit: number; reviewLimit: number; dayEnd: Date }): Promise<StudyCard[]> {
  const fields = 'id, deck_id, front, back, front_html, back_html, explanation, clinical_pearl, mnemonic, subject, tags, note_types(css)';
  const review = 'state, step, ease, interval_days, due_at, lapses, reps, suspended, buried_until';
  const ofType = await typeFilter(type);
  const [seen, fresh] = await Promise.all([
    supabase
      .from('card_reviews')
      .select(`${review}, cards!inner(${fields})`)
      .eq('user_id', await uid())
      .eq('suspended', false)
      .in('state', ['new', 'learning', 'relearning', 'review']) // 'new' with a row: once suspended
      .lt('due_at', limits.dayEnd.toISOString())
      .in('cards.deck_id', deckIds)
      .or(ofType, { referencedTable: 'cards' })
      .order('due_at')
      .limit(1000),
    supabase
      .from('cards')
      .select(`${fields}, card_reviews(state)`)
      .in('deck_id', deckIds)
      .or(ofType)
      .is('card_reviews', null)
      .order('position')
      .order('id')
      .limit(Math.max(limits.newLimit, 1)),
  ]);
  fail(seen.error);
  fail(fresh.error);
  type Raw = Omit<StudyCard, 'css' | 'review'> & { note_types: { css: string } | null };
  const toCard = ({ note_types, ...r }: Raw, rev: StudyCard['review']): StudyCard => ({ ...r, css: note_types?.css ?? null, review: rev });
  let reviews = 0;
  const due = ((seen.data ?? []) as unknown as (NonNullable<StudyCard['review']> & { buried_until: string | null; cards: Raw })[])
    .filter((r) => {
      if (r.state !== 'review') return true;
      if (r.buried_until && new Date(r.buried_until) > new Date()) return false;
      return ++reviews <= limits.reviewLimit;
    })
    .map(({ cards, ...r }) => toCard(cards, r));
  const news = limits.newLimit > 0 ? ((fresh.data ?? []) as unknown as (Raw & { card_reviews?: unknown })[]).map(({ card_reviews: _, ...r }) => toCard(r as Raw, null)) : [];
  return [...due, ...news];
}

/** The note-type CSS an imported card is styled with. */
export async function noteCss(cardId: string): Promise<string | null> {
  const { data, error } = await supabase.from('cards').select('note_types(css)').eq('id', cardId).single();
  fail(error);
  return (data as unknown as { note_types: { css: string } | null }).note_types?.css ?? null;
}

/** Up to `limit` cards for practice (no scheduling), shuffled if asked. */
export async function practiceCards(deckIds: string[], shuffle: boolean, limit = 200): Promise<StudyCard[]> {
  const { count } = await supabase.from('cards').select('id', { count: 'exact', head: true }).in('deck_id', deckIds);
  const start = shuffle && (count ?? 0) > limit ? Math.floor(Math.random() * ((count ?? 0) - limit)) : 0;
  const { data, error } = await supabase
    .from('cards')
    .select('id, deck_id, front, back, front_html, back_html, explanation, clinical_pearl, mnemonic, subject, tags, note_types(css), card_reviews(suspended)')
    .in('deck_id', deckIds)
    .order('position')
    .order('id')
    .range(start, start + limit - 1);
  fail(error);
  const rows = (data ?? []) as unknown as (Omit<StudyCard, 'css' | 'review'> & { note_types: { css: string } | null; card_reviews: { suspended: boolean }[] })[];
  const cards = rows.filter((r) => !r.card_reviews?.[0]?.suspended).map(({ note_types, card_reviews: _, ...r }) => ({ ...r, css: note_types?.css ?? null, review: null }));
  if (shuffle) {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
  }
  return cards;
}

export async function addMistake(m: { question: string; answer: string; explanation?: string; subject?: string }) {
  const deck = await mistakeDeckId();
  await addCards(deck, [{ front: m.question, back: m.answer, explanation: m.explanation, subject: m.subject }]);
}

// ── Study ───────────────────────────────────────────────────────────────────

/** Today's cards for a deck (and its sub-decks), within its limits. */
export async function studyQueue(deckId: string, limits: { newLimit: number; reviewLimit: number }): Promise<StudyCard[]> {
  const { data, error } = await supabase.rpc('fc_study_queue', {
    p_deck: deckId,
    p_tz: timeZone(),
    p_new_limit: limits.newLimit,
    p_review_limit: limits.reviewLimit,
    p_mode: 'due',
  });
  fail(error);
  return (data as StudyCard[]) ?? [];
}

/** Today's cards for several top-level decks, each within its own limits, at most `cap` new and reviews apiece. */
export async function studyQueues(nodes: DeckNode[], cap = Infinity): Promise<StudyCard[]> {
  const lists = await Promise.all(
    nodes
      .filter((n) => n.due.new + n.due.learn + n.due.review > 0)
      .map((n) => studyQueue(n.deck.id, { newLimit: Math.min(cap, n.due.new), reviewLimit: Math.min(cap, n.due.review) })),
  );
  return lists.flat();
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
    repetitions: r.reps - r.lapses > 0 ? r.reps - r.lapses : 0,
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
  progressChanged();
}

/** Forget a deck's progress (cards become new again). */
export async function resetDeckProgress(deckIds: string[]) {
  progressChanged();
  const me = await uid();
  // PostgREST returns at most 1000 rows a page. Deleting shrinks the set, so
  // always read the first page until nothing is left.
  for (;;) {
    const { data, error } = await supabase.from('card_reviews').select('card_id, cards!inner(deck_id)').eq('user_id', me).in('cards.deck_id', deckIds).limit(200);
    fail(error);
    if (!data?.length) return;
    const { error: e2 } = await supabase
      .from('card_reviews')
      .delete()
      .eq('user_id', me)
      .in('card_id', data.map((r) => r.card_id as string));
    fail(e2);
  }
}

/** Every card of a deck (own cards and sub-decks) as Anki-ready text. */
export async function exportDeck(deckIds: string[], names: Map<string, string>): Promise<{ text: string; count: number }> {
  const cell = (s: string | null) => `"${(s ?? '').replace(/"/g, '""')}"`;
  const lines = ['#separator:tab', '#html:true', '#deck column:4', '#tags column:5'];
  let count = 0;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('cards')
      .select('deck_id, front, back, front_html, back_html, clinical_pearl, tags')
      .in('deck_id', deckIds)
      .order('position')
      .order('id')
      .range(from, from + 999);
    fail(error);
    for (const c of data ?? []) {
      const back = c.back_html ? (c.back_html as string).split(/<hr[^>]*id=["']?answer["']?[^>]*>/i).pop()! : escapeHtml(c.back as string);
      lines.push([cell((c.front_html as string) ?? escapeHtml(c.front as string)), cell(back), cell(c.clinical_pearl as string), cell(names.get(c.deck_id as string) ?? ''), cell(((c.tags as string[]) ?? []).join(' '))].join('\t'));
      count++;
    }
    if ((data?.length ?? 0) < 1000) break;
  }
  return { text: lines.join('\n'), count };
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
