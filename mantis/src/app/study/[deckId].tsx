import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { CircleCheck, EllipsisVertical } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CardView } from '@/components/flashcards/CardView';
import { CardEditorSheet } from '@/components/flashcards/sheets';
import { Button, IconButton } from '@/components/ui/controls';
import { TopBar } from '@/components/ui/Page';
import { Sheet } from '@/components/ui/Sheet';
import { Card, EmptyState, ListRow, ProgressBar, StatTile } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { flattenTree, moreNew, practiceCards, setSuspended, studyQueue, studyQueueOfType, studyQueues, toSchedState, type StudyCard } from '@/features/flashcards/api';
import { cardTypeLabel, isCardType, type CardType } from '@/features/flashcards/card-types';
import { buriedCards, buryCard } from '@/features/flashcards/bury';
import { offlinePractice, offlineQueue, withDeadline } from '@/features/flashcards/offline';
import { flushOutbox, saveAnswer } from '@/features/flashcards/outbox';
import { cancelLearningReminder, scheduleLearningReminder } from '@/features/flashcards/reminders';
import { answerCard, formatDelay, previewIntervals, RATINGS, startOfStudyDay, type Rating, type SchedState } from '@/features/flashcards/scheduler';
import { useFlashcards } from '@/features/flashcards/store';
import { useTheme } from '@/lib/theme';

const LEARN_AHEAD_MS = 20 * 60_000;
/** Without a daily limit, cards arrive in batches; the next is fetched when this few are left. */
const BATCH = 50;
const REFILL_AT = 10;

type Item = { card: StudyCard; state: SchedState | null };
type Queue = { learning: Item[]; reviews: Item[]; news: Item[] };
type Current = Item & { from: 'learning' | 'reviews' | 'news' };
type Bucket = 'new' | 'learn' | 'review';

function bucketOf(s: SchedState | null): Bucket {
  if (!s || s.state === 'new') return 'new';
  if (s.state === 'review') return 'review';
  return 'learn';
}

/** Asks the server; falls back to downloaded decks when it can't be reached (or straight away when known offline). */
async function orDownloaded(online: () => Promise<StudyCard[]>, local: () => Promise<StudyCard[] | null>, offline: boolean): Promise<StudyCard[]> {
  const saved = offline ? await local() : null;
  if (saved) return saved;
  try {
    return await withDeadline(online(), 15_000);
  } catch (e) {
    const cards = await local();
    if (cards) return cards;
    throw e;
  }
}

export default function StudyScreen() {
  const { deckId, mode, more, type } = useLocalSearchParams<{ deckId: string; mode?: string; more?: string; type?: string }>();
  const { c } = useTheme();
  const { ready, error, reload } = useFlashcards();
  // Limits come from the library, so wait for it (deep links, reloads).
  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, backgroundColor: c.app }}>
        {error ? (
          <>
            <T size={15} tone="fg2" align="center">
              Couldn’t load your decks. Check your connection.
            </T>
            <Button onPress={reload} style={{ alignSelf: 'center' }}>
              Try again
            </Button>
          </>
        ) : (
          <ActivityIndicator color={c.fg3} />
        )}
      </View>
    );
  }
  return <Session key={`${deckId}:${mode ?? ''}:${more ?? ''}:${type ?? ''}`} deckId={deckId} practice={mode === 'practice' || mode === 'all'} more={Math.min(200, Number(more) || 0)} type={isCardType(type) ? type : null} />;
}

/**
 * One sitting. `practice` runs through cards without touching the schedule or
 * stats: seeing a card early must not push its next review further away.
 * `more` adds new cards beyond today's limit; those are graded as usual.
 */
function Session({ deckId, practice, more, type }: { deckId: string; practice: boolean; more: number; type: CardType | null }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { cfg, tree, rows, reload, goal, plan, totals, offline } = useFlashcards();

  const all = deckId === 'all';
  const node = useMemo(() => flattenTree(tree).find((n) => n.deck.id === deckId), [tree, deckId]);
  const name = all ? 'Everything due' : (node?.deck.title ?? 'Study');
  const title = type ? `${cardTypeLabel(type)} · ${name}` : name;

  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState<Queue>({ learning: [], reviews: [], news: [] });
  const [current, setCurrent] = useState<Current | null>(null);
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [tally, setTally] = useState({ again: 0, hard: 0, good: 0, easy: 0, xp: 0, ms: 0 });
  const [initialTotal, setInitialTotal] = useState(0);
  const [failed, setFailed] = useState(false);
  const [goalAtStart] = useState(goal);
  const [newAtStart] = useState(all ? totals.new : (node?.due.new ?? 0));
  const [newDone, setNewDone] = useState(0);
  const seen = useRef(new Set<string>());
  const refilling = useRef(false);
  const [exhausted, setExhausted] = useState(false);
  const toldOffline = useRef(false);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const qRef = useRef(q);
  const shownAt = useRef(0);
  const sinceNew = useRef(0);
  const queued = useRef(false);
  const { learning, reviews, news } = q;

  /** Anki's order: learning cards when due, reviews mixed with new, then learn-ahead. */
  const pickNext = useCallback((next: Queue): Current | null => {
    const now = Date.now();
    const sorted = [...next.learning].sort((a, b) => new Date(a.state!.dueAt).getTime() - new Date(b.state!.dueAt).getTime());
    const dueLearn = sorted.find((i) => new Date(i.state!.dueAt).getTime() <= now);
    if (dueLearn) return { ...dueLearn, from: 'learning' };
    const { reviews: r, news: n } = next;
    if (r.length || n.length) {
      const ratio = n.length ? Math.max(1, Math.floor(r.length / n.length)) : Infinity;
      if (n.length && (!r.length || sinceNew.current >= ratio)) {
        sinceNew.current = 0;
        return { ...n[0], from: 'news' };
      }
      sinceNew.current += 1;
      return { ...r[0], from: 'reviews' };
    }
    const ahead = sorted.find((i) => new Date(i.state!.dueAt).getTime() <= now + LEARN_AHEAD_MS);
    return ahead ? { ...ahead, from: 'learning' } : null;
  }, []);

  /** Saves the queue and moves on to the next card. */
  const commit = useCallback(
    (next: Queue) => {
      qRef.current = next;
      setQ(next);
      const pick = pickNext(next);
      setCurrent(pick);
      setSide('front');
      shownAt.current = Date.now();
    },
    [pickNext],
  );

  const endless = !cfg.limits && !practice;
  /** Today's cards from the server; without limits, one batch on top of what's in hand. */
  const fetchDue = useCallback(
    async (inHand = 0): Promise<StudyCard[]> => {
      const cap = endless ? BATCH + inHand : Infinity;
      if (!all && !node) return [];
      const dayEnd = startOfStudyDay(new Date(), 1, cfg.dayStartHour);
      const groups = (all ? tree : [node!]).map((n) => ({
        deckIds: flattenTree([n]).map((d) => d.deck.id),
        newLimit: Math.min(cap, Math.max(n.due.new, all ? 0 : more)),
        reviewLimit: Math.min(cap, n.due.review),
      }));
      const { deckIds, ...limits } = groups[0] ?? { deckIds: [], newLimit: 0, reviewLimit: 0 };
      return orDownloaded(
        () => (all ? studyQueues(tree, cap) : type ? studyQueueOfType(deckIds, type, { ...limits, dayEnd }) : studyQueue(deckId, limits)),
        () => offlineQueue(groups, { dayEnd, type, random: cfg.newOrder === 'random' }),
        offline,
      );
    },
    [endless, all, tree, node, more, type, deckId, cfg.dayStartHour, cfg.newOrder, offline],
  );

  // Load the queue (after sending any answers saved offline).
  useEffect(() => {
    let alive = true;
    cancelLearningReminder().catch(() => {});
    (async () => {
      await withDeadline(flushOutbox(), 5000).catch(() => 0);
      try {
        const scope = (node ? flattenTree([node]) : flattenTree(tree)).map((n) => n.deck.id);
        const buried = practice ? new Set<string>() : await buriedCards();
        const fetched = practice
          ? await orDownloaded(
              () => practiceCards(scope, true),
              () => offlinePractice(scope),
              offline,
            )
          : await fetchDue();
        if (!alive) return;
        const items = fetched.filter((x) => !buried.has(x.id)).map((card) => ({ card, state: toSchedState(card) }));
        setInitialTotal(items.length);
        for (const i of items) seen.current.add(i.card.id);
        commit(
          practice
            ? { learning: [], reviews: items, news: [] }
            : {
                learning: items.filter((i) => bucketOf(i.state) === 'learn'),
                reviews: items.filter((i) => bucketOf(i.state) === 'review'),
                news: items.filter((i) => bucketOf(i.state) === 'new'),
              },
        );
      } catch (e) {
        if (!alive) return;
        setFailed(true);
        toast(e instanceof Error ? e.message : 'Could not load cards', 'error');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // Load once per screen; counts from the store are a snapshot at entry.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // No daily limit: top up before the cards in hand run out.
  const inHand = reviews.length + news.length;
  useEffect(() => {
    if (!endless || loading || failed || inHand > REFILL_AT || refilling.current || exhausted) return;
    refilling.current = true;
    (async () => {
      try {
        // The server must know these answers, or it would send the same cards again.
        await withDeadline(flushOutbox(), 5000).catch(() => 0);
        const buried = await buriedCards();
        const more = (await fetchDue(REFILL_AT * 2)).filter((x) => !seen.current.has(x.id) && !buried.has(x.id));
        for (const x of more) seen.current.add(x.id);
        if (!more.length) {
          setExhausted(true);
          return;
        }
        const items = more.map((card) => ({ card, state: toSchedState(card) }));
        const cur = qRef.current;
        const next: Queue = {
          learning: [...cur.learning, ...items.filter((i) => bucketOf(i.state) === 'learn')],
          reviews: [...cur.reviews, ...items.filter((i) => bucketOf(i.state) === 'review')],
          news: [...cur.news, ...items.filter((i) => bucketOf(i.state) === 'new')],
        };
        qRef.current = next;
        setQ(next);
        setCurrent((c) => {
          if (c) return c;
          shownAt.current = Date.now();
          return pickNext(next);
        });
      } catch {
        // Offline: the cards in hand still work; the next answer tries again.
      } finally {
        refilling.current = false;
      }
    })();
  }, [endless, loading, failed, inHand, exhausted, fetchDue, pickNext]);

  // Waiting on learning cards: check every few seconds so they appear when due.
  const waiting = !loading && !current && learning.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => {
      setClock(Date.now());
      const pick = pickNext(qRef.current);
      if (pick) {
        setCurrent(pick);
        setSide('front');
        shownAt.current = Date.now();
      }
    }, 5000);
    return () => clearInterval(t);
  }, [waiting, pickNext]);

  const done = !loading && !current && learning.length === 0 && reviews.length === 0 && news.length === 0;
  const finished = !loading && !current;

  // Leaving with learning cards still pending: nudge when they're back.
  useEffect(() => {
    if (!finished || queued.current || learning.length === 0) return;
    queued.current = true;
    const first = Math.min(...learning.map((i) => new Date(i.state!.dueAt).getTime()));
    scheduleLearningReminder(new Date(first), learning.length).catch(() => {});
  }, [finished, learning]);

  const without = (from: Current['from'], id: string): Queue => {
    const cur = qRef.current;
    return {
      learning: from === 'learning' ? cur.learning.filter((i) => i.card.id !== id) : cur.learning,
      reviews: from === 'reviews' ? cur.reviews.filter((i) => i.card.id !== id) : cur.reviews,
      news: from === 'news' ? cur.news.filter((i) => i.card.id !== id) : cur.news,
    };
  };

  const grade = useCallback(
    (rating: Rating) => {
      if (!current || side !== 'back') return;
      if (practice) {
        const rest = without(current.from, current.card.id);
        // Missed: it comes round again at the end.
        if (rating === 1) rest.reviews = [...rest.reviews, { card: current.card, state: null }];
        const k = (['again', 'hard', 'good', 'easy'] as const)[rating - 1];
        setTally((t) => ({ ...t, [k]: t[k] + 1 }));
        commit(rest);
        return;
      }
      const now = new Date();
      const next = answerCard(current.state, rating, cfg, now);
      const ms = Math.min(60_000, Date.now() - shownAt.current);
      if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});

      saveAnswer({ deckId: current.card.deck_id, cardId: current.card.id, rating, prev: current.state, next, timeMs: ms, at: now }).then((r) => {
        if (r === 'saved' || toldOffline.current) return;
        toldOffline.current = true;
        toast('Offline: your answers are saved here and will sync later', 'info');
      });

      const rest = without(current.from, current.card.id);
      // Still learning today: it comes back in this session.
      const endOfDay = startOfStudyDay(now, 1, cfg.dayStartHour).getTime();
      if ((next.state === 'learning' || next.state === 'relearning') && new Date(next.dueAt).getTime() < endOfDay) {
        rest.learning = [...rest.learning.filter((i) => i.card.id !== current.card.id), { card: current.card, state: next }];
      }
      const key = (['again', 'hard', 'good', 'easy'] as const)[rating - 1];
      if (current.from === 'news') setNewDone((n) => n + 1);
      setTally((t) => ({ ...t, [key]: t[key] + 1, xp: t.xp + (rating === 1 ? 5 : rating === 2 ? 10 : 15), ms: t.ms + ms }));
      commit(rest);
    },
    [current, side, cfg, toast, commit, practice],
  );

  // Space / Enter flips, 1–4 grade, Esc leaves (web / keyboards).
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    function onKey(e: KeyboardEvent) {
      // Typing in the card editor (or using an open sheet) isn't grading.
      if (menu || editing || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement | null)?.closest?.('input, textarea')) return;
      if (e.key === 'Escape') return close();
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        setSide('back');
        return;
      }
      const n = Number(e.key);
      if (n >= 1 && n <= 4) grade(n as Rating);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [grade, menu, editing]); // eslint-disable-line react-hooks/exhaustive-deps

  function close() {
    reload();
    if (router.canGoBack()) router.back();
    else router.replace('/flashcards');
  }

  async function skip(kind: 'suspend' | 'bury') {
    if (!current) return;
    setMenu(false);
    try {
      if (kind === 'suspend') await setSuspended(current.card.id, true);
      else await buryCard(current.card.id, startOfStudyDay(new Date(), 1, cfg.dayStartHour));
      commit(without(current.from, current.card.id));
      toast(kind === 'suspend' ? 'Card suspended' : 'Card buried until tomorrow');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not update the card', 'error');
    }
  }

  const reviewed = tally.again + tally.hard + tally.good + tally.easy;
  const recall = reviewed ? Math.round(((reviewed - tally.again) / reviewed) * 100) : 0;
  const counts = {
    // All that's left, not just the batch in hand.
    new: endless && !type && !exhausted ? Math.max(news.length, newAtStart - newDone) : news.length,
    learn: learning.length,
    review: reviews.length,
  };
  const cur = current ? bucketOf(current.state) : null;
  const previews = current ? previewIntervals(current.state, cfg) : null;
  const isMine = Boolean(current && rows.find((r) => r.id === current.card.deck_id)?.is_mine);
  const goalDone = goalAtStart.done + (plan.unit === 'minutes' ? Math.floor(tally.ms / 60000) : reviewed);
  const left = counts.new + counts.learn + counts.review;
  const progress = endless ? Math.min(100, (goalDone / goalAtStart.target) * 100) : initialTotal ? Math.min(100, (reviewed / (reviewed + left || 1)) * 100) : 0;
  // Once, when the goal is reached mid-session.
  const goalHit = !practice && goalAtStart.done < goalAtStart.target && goalDone >= goalAtStart.target;
  useEffect(() => {
    if (goalHit) toast('Today’s goal reached. Keep going, or stop whenever you like.');
  }, [goalHit, toast]);
  const nextLearn = learning.length ? Math.min(...learning.map((i) => new Date(i.state!.dueAt).getTime())) : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.app, paddingTop: insets.top }}>
      <View style={{ flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20 }}>
        <TopBar
          backIcon="x"
          onBack={close}
          title={title}
          subtitle={loading ? 'Loading…' : practice ? `Practice · ${left} left` : finished ? 'Done' : `Goal ${goalDone}/${goalAtStart.target}${plan.unit === 'minutes' ? ' min' : ''}`}
          actions={
            current ? (
              <IconButton label="Card actions" onPress={() => setMenu(true)}>
                <EllipsisVertical size={20} strokeWidth={1.75} color={c.fg2} />
              </IconButton>
            ) : null
          }
        />
        <ProgressBar progress={progress} height={4} />

        {loading ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color={c.fg3} />
          </View>
        ) : current && previews ? (
          <>
            {/* Anki's counts: the current card's queue is underlined. */}
            {!practice && <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 14, paddingTop: 14 }}>
              {(
                [
                  ['new', counts.new, c.onInfo],
                  ['learn', counts.learn, c.onIncorrect],
                  ['review', counts.review, c.onCorrect],
                ] as const
              ).map(([k, n, col]) => (
                <T key={k} size={15} mono color={col} style={{ textDecorationLine: cur === k ? 'underline' : 'none' }}>
                  {n}
                </T>
              ))}
            </View>}
            <View style={{ flex: 1, paddingVertical: 16 }}>
              <Pressable
                onPress={() => side === 'front' && setSide('back')}
                style={{ flex: 1, borderRadius: 20, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, padding: 20, overflow: 'hidden' }}
              >
                <CardView card={current.card} side={side} onTap={() => side === 'front' && setSide('back')} />
              </Pressable>
            </View>
            <View style={{ gap: 8, paddingBottom: Math.max(insets.bottom, 20), paddingTop: 4 }}>
              {side === 'back' ? (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {RATINGS.map(({ rating, label }) => (
                    <Pressable
                      key={rating}
                      onPress={() => grade(rating)}
                      style={({ pressed }) => ({
                        flex: 1,
                        height: 60,
                        borderRadius: 14,
                        borderWidth: 1,
                        borderColor: c.line2,
                        backgroundColor: pressed ? c.hover : c.surface,
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 2,
                      })}
                    >
                      <T size={15} weight={600} tone={rating === 1 ? 'onIncorrect' : rating === 3 ? 'onCorrect' : 'fg'}>
                        {label}
                      </T>
                      {!practice && (
                        <T size={12} mono tone="fg3">
                          {previews[rating]}
                        </T>
                      )}
                    </Pressable>
                  ))}
                </View>
              ) : (
                <Button variant="secondary" size="lg" fullWidth style={{ height: 60 }} onPress={() => setSide('back')}>
                  Show answer
                </Button>
              )}
              {Platform.OS === 'web' && (
                <T size={12} tone="fg4" align="center">
                  Space to flip · 1–4 to grade · Esc to leave
                </T>
              )}
            </View>
          </>
        ) : (
          <>
            <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
              <EmptyState
                icon={<CircleCheck size={24} strokeWidth={1.75} color={c.fg3} />}
                title={failed ? 'Couldn’t load the cards' : practice && initialTotal ? 'Practice done' : done || !nextLearn ? 'All caught up' : 'Nice work for now'}
                body={
                  failed
                    ? 'Check your connection and try again.'
                    : practice && initialTotal
                    ? 'Practice doesn’t change when cards are due.'
                    : nextLearn
                    ? `${learning.length} ${learning.length === 1 ? 'card comes' : 'cards come'} back in ${formatDelay(new Date(clock), new Date(nextLearn).toISOString())}. Stay here or come back later.`
                    : initialTotal === 0
                      ? cfg.limits
                      ? 'Nothing is due in this deck right now. New cards unlock each day.'
                      : 'Nothing is left to study here right now.'
                      : `You reviewed ${reviewed} ${reviewed === 1 ? 'card' : 'cards'}. They’ll come back when they’re due.`
                }
              />
              {reviewed > 0 && (
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <StatTile label="Reviewed" value={reviewed} />
                  <StatTile label="Recalled" value={recall} unit="%" />
                  {!practice && <StatTile label="XP" value={`+${tally.xp}`} />}
                </View>
              )}
              {!practice && !failed && reviewed > 0 && (
                <T size={14} tone={goalDone >= goalAtStart.target ? 'onCorrect' : 'fg3'} align="center">
                  {goalDone >= goalAtStart.target
                    ? 'You reached today’s goal.'
                    : `${goalAtStart.target - goalDone} ${plan.unit === 'minutes' ? 'min' : 'cards'} left to reach today’s goal.`}
                </T>
              )}
              {initialTotal === 0 && !all && !practice && !failed && (
                <Button variant="secondary" fullWidth onPress={() => router.replace(node && moreNew(node, cfg) ? `/study/${deckId}?more=${moreNew(node, cfg)}` : `/study/${deckId}?mode=practice`)}>
                  {node && moreNew(node, cfg) ? `Study ${moreNew(node, cfg)} new cards` : 'Practise this deck (not saved)'}
                </Button>
              )}
            </View>
            <View style={{ paddingBottom: Math.max(insets.bottom, 20) }}>
              <Button size="lg" fullWidth onPress={close}>
                Done
              </Button>
            </View>
          </>
        )}
      </View>

      <Sheet open={menu} onClose={() => setMenu(false)} title="This card">
        <Card flush>
          {isMine && current && (
            <ListRow
              title="Edit card"
              subtitle="Fix a typo or add a pearl"
              chevron
              divider
              onPress={() => {
                setMenu(false);
                setEditing(true);
              }}
            />
          )}
          {!practice && <ListRow title="Bury" subtitle="Hide it until tomorrow" chevron divider onPress={() => skip('bury')} />}
          <ListRow title="Suspend" subtitle="Stop showing it (undo from the deck page)" chevron onPress={() => skip('suspend')} />
        </Card>
      </Sheet>
      {current && (
        <CardEditorSheet
          open={editing}
          onClose={() => setEditing(false)}
          editing={{
            id: current.card.id,
            deck_id: current.card.deck_id,
            front: current.card.front,
            back: current.card.back,
            explanation: current.card.explanation,
            clinical_pearl: current.card.clinical_pearl,
            mnemonic: current.card.mnemonic,
            subject: current.card.subject,
            front_html: current.card.front_html,
            back_html: current.card.back_html,
            position: 0,
          }}
          onSaved={() => toast('Changes show next time this card comes up', 'info')}
        />
      )}
    </View>
  );
}
