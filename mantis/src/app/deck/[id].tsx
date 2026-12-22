import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ChevronDown, ChevronRight, Layers, Search } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { CardView } from '@/components/flashcards/CardView';
import { DeckList } from '@/components/flashcards/DeckList';
import { CardEditorSheet, CreateDeckSheet, MoveDeckSheet, RenameDeckSheet } from '@/components/flashcards/sheets';
import { Button, Chip, SegmentedControl, Toggle } from '@/components/ui/controls';
import { TextField } from '@/components/ui/Field';
import { Page, TopBar } from '@/components/ui/Page';
import { Sheet } from '@/components/ui/Sheet';
import { Card, EmptyState, H2, ListRow, Skeleton } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { deleteCard, deleteDeck, exportDeck, flattenTree, listCards, moreNew, noteCss, removeDeck, resetDeckProgress, setDeckPublic, setSuspended, type CardRow, type CardSort, type CardStatus, type DeckRow } from '@/features/flashcards/api';
import { CARD_TYPES, cardTypeLabel, type CardType } from '@/features/flashcards/card-types';
import { saveTextFile } from '@/features/flashcards/export';
import { useFlashcards } from '@/features/flashcards/store';
import { subjectName } from '@/lib/config/subjects';
import { confirm } from '@/lib/confirm';
import { useTheme } from '@/lib/theme';

const PAGE = 50;
const STATUSES: { id: CardStatus; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'learning', label: 'Learning' },
  { id: 'due', label: 'Due now' },
  { id: 'suspended', label: 'Suspended' },
];
const SORTS: { id: CardSort; label: string }[] = [
  { id: 'deck', label: 'Deck order' },
  { id: 'soonest', label: 'Due soonest' },
  { id: 'forgotten', label: 'Most forgotten' },
];

/** One labelled row of filter chips. Tapping the chosen one clears it. */
function FilterRow<V extends string>({ label, options, value, onChange }: { label: string; options: { id: V; label: string }[]; value: V | null; onChange: (v: V) => void }) {
  return (
    <View style={{ gap: 6 }}>
      <T size={13} weight={500} tone="fg3">
        {label}
      </T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((o) => (
          <Chip key={o.id} active={value === o.id} onPress={() => onChange(o.id)}>
            {o.label}
          </Chip>
        ))}
      </View>
    </View>
  );
}

/** "New", "Learning", "12d", "Suspended": where this card is for you. */
function cardState(card: CardRow): string {
  const r = card.card_reviews?.[0];
  if (r?.suspended) return 'Suspended';
  if (!r || r.state === 'new') return 'New';
  if (r.state !== 'review') return 'Learning';
  return `${r.interval_days}d`;
}

function SectionToggle({ title, open, onPress, action }: { title: string; open: boolean; onPress: () => void; action?: React.ReactNode }) {
  const { c } = useTheme();
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36, marginTop: 4 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onPress} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon size={18} strokeWidth={2} color={c.fg3} />
        <T size={15} weight={600}>
          {title}
        </T>
      </Pressable>
      {action}
    </View>
  );
}

export default function DeckScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const toast = useToast();
  const { tree, cfg, reload, ready } = useFlashcards();
  const node = useMemo(() => flattenTree(tree).find((n) => n.deck.id === id), [tree, id]);
  const deck = node?.deck;
  const scope = useMemo(() => (node ? flattenTree([node]) : []), [node]);
  const scopeKey = scope.map((n) => n.deck.id).join(',');

  const [search, setSearch] = useState('');
  const [type, setType] = useState<CardType | null>(null);
  const [status, setStatus] = useState<CardStatus | null>(null);
  const [sort, setSort] = useState<CardSort>('deck');
  const [cards, setCards] = useState<CardRow[] | null>(null);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [showDecks, setShowDecks] = useState(true);
  const [showCards, setShowCards] = useState(true);
  const [open, setOpen] = useState<CardRow | null>(null);
  const [openCss, setOpenCss] = useState<string | null>(null);
  const [side, setSide] = useState<'front' | 'back'>('back');
  const [editing, setEditing] = useState<CardRow | null>(null);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<DeckRow | null>(null);
  const [moving, setMoving] = useState<DeckRow | null>(null);
  const [subDeck, setSubDeck] = useState(false);
  const [busy, setBusy] = useState<'export' | null>(null);
  const request = useRef(0);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/flashcards'));

  const load = useCallback(
    async (p: number, q: string) => {
      if (!scopeKey) return;
      const mine = ++request.current;
      try {
        const list = await listCards(scopeKey.split(','), { search: q, type, status, sort }, p, PAGE);
        if (mine !== request.current) return; // a newer search has started
        setCards((cur) => (p === 0 ? list : [...(cur ?? []), ...list]));
        setMore(list.length === PAGE);
        setPage(p);
      } catch {
        if (mine === request.current) {
          setCards((cur) => cur ?? []);
          toast('Could not load the cards', 'error');
        }
      }
    },
    [scopeKey, toast, type, status, sort],
  );
  useEffect(() => {
    const t = setTimeout(() => load(0, search), search ? 250 : 0);
    return () => clearTimeout(t);
  }, [search, load]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  if (!deck || !node) {
    return (
      <Page focus>
        <TopBar onBack={back} title="Deck" />
        {ready ? (
          <Card>
            <EmptyState compact icon={<Layers size={24} strokeWidth={1.75} color={c.fg3} />} title="Deck not found" body="It may have been removed from your library." />
          </Card>
        ) : (
          <Skeleton height={200} radius={16} />
        )}
      </Page>
    );
  }

  const dueTotal = node.due.new + node.due.learn + node.due.review;
  const extra = moreNew(node, cfg);
  const filtered = Boolean(search || type || status || sort !== 'deck');
  const folder = node.children.length > 0;
  const openDeckMine = open ? scope.find((n) => n.deck.id === open.deck_id)?.deck.is_mine : false;
  const openSuspended = Boolean(open?.card_reviews?.[0]?.suspended);

  /** Runs an action, reporting failure instead of silently doing nothing. */
  async function attempt(fn: () => Promise<unknown>, failed: string): Promise<boolean> {
    try {
      await fn();
      return true;
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : failed, 'error');
      return false;
    }
  }

  async function onDelete() {
    if (!deck) return;
    const inside = scope.length > 1 ? ` and the ${scope.length - 1} ${scope.length === 2 ? 'deck' : 'decks'} inside it` : '';
    if (!(await confirm(`Delete “${deck.title}”?`, `This deletes the deck${inside}, with all cards, for good.`, 'Delete'))) return;
    if (await attempt(() => deleteDeck(deck.id), 'Could not delete')) {
      back();
      reload();
    }
  }
  async function onRemove() {
    if (!deck) return;
    if (!(await confirm(`Remove “${deck.title}”?`, 'It leaves your library. Your progress is kept if you add it again.', 'Remove'))) return;
    if (await attempt(() => removeDeck(deck.id), 'Could not remove')) {
      back();
      reload();
    }
  }
  async function onReset() {
    if (!(await confirm('Reset progress?', `Every card here${folder ? ', in all sub-decks,' : ''} becomes new again. Your review history stays in your stats.`, 'Reset'))) return;
    if (await attempt(() => resetDeckProgress(scope.map((n) => n.deck.id)), 'Could not reset')) {
      await Promise.all([reload(), load(0, search)]);
      toast('Progress reset');
    }
  }
  async function onExport() {
    if (!deck || busy) return;
    setBusy('export');
    await attempt(async () => {
      const { text, count } = await exportDeck(scopeKey.split(','), new Map(scope.map((n) => [n.deck.id, n.deck.title])));
      if (!count) throw new Error('This deck has no cards to export');
      await saveTextFile(`${deck.title.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80)}.txt`, text);
    }, 'Could not export');
    setBusy(null);
  }
  function openCard(card: CardRow) {
    setOpen(card);
    setSide('back');
    setOpenCss(null);
    if (card.front_html) noteCss(card.id).then(setOpenCss).catch(() => {});
  }

  return (
    <Page focus>
      <TopBar onBack={back} title={deck.title} subtitle={deck.subject ? subjectName(deck.subject) : folder ? 'Folder' : undefined} />

      <Card style={{ gap: 16, padding: 20 }}>
        <View style={{ flexDirection: 'row' }}>
          {(
            [
              ['New', node.due.new, c.onInfo],
              ['Learning', node.due.learn, c.onIncorrect],
              ['To review', node.due.review, c.onCorrect],
            ] as const
          ).map(([label, n, col]) => (
            <View key={label} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
              <T size={28} lh={32} mono color={n ? col : c.fg4}>
                {n}
              </T>
              <T size={13} tone="fg3">
                {label}
              </T>
            </View>
          ))}
        </View>
        {dueTotal === 0 && extra > 0 ? (
          <>
            <T size={14} tone="fg3" align="center">
              Today’s new cards here are done.
            </T>
            <Button size="lg" fullWidth onPress={() => router.push(`/study/${deck.id}?more=${extra}`)}>
              {`Study ${extra} more`}
            </Button>
          </>
        ) : (
          <Button size="lg" fullWidth disabled={dueTotal === 0} onPress={() => router.push(`/study/${deck.id}`)}>
            {dueTotal ? 'Study' : 'Nothing due today'}
          </Button>
        )}
        {node.cards > 0 && (
          <Button variant="ghost" fullWidth onPress={() => router.push(`/study/${deck.id}?mode=practice`)}>
            {node.cards > 200 ? 'Practise 200 random cards (not saved)' : 'Practise all cards (not saved)'}
          </Button>
        )}
        {deck.description ? (
          <T size={14} tone="fg3">
            {deck.description}
          </T>
        ) : null}
      </Card>

      {folder && (
        <>
          <SectionToggle title={`Sub-decks · ${node.children.length}`} open={showDecks} onPress={() => setShowDecks((v) => !v)} />
          {showDecks && <DeckList nodes={node.children} />}
        </>
      )}

      <SectionToggle
        title={`Cards · ${node.cards.toLocaleString()}`}
        open={showCards}
        onPress={() => setShowCards((v) => !v)}
        action={
          deck.is_mine ? (
            <Button size="sm" variant="secondary" onPress={() => setAdding(true)}>
              Add card
            </Button>
          ) : undefined
        }
      />
      {showCards && (
        <>
          {node.cards > 0 && (
            <TextField
              label={folder ? 'Search all cards in here' : 'Search this deck'}
              placeholder="Question or answer text"
              value={search}
              onChangeText={setSearch}
              autoCapitalize="none"
              leading={<Search size={18} strokeWidth={1.75} color={c.fg3} />}
            />
          )}
          {node.cards > 0 && (
            <>
              <FilterRow label="Card type" options={CARD_TYPES} value={type} onChange={(v) => setType(type === v ? null : v)} />
              <FilterRow label="Status" options={STATUSES} value={status} onChange={(v) => setStatus(status === v ? null : v)} />
              <FilterRow label="Sort by" options={SORTS} value={sort} onChange={setSort} />
              {type && (
                <Button fullWidth variant="secondary" onPress={() => router.push(`/study/${deck.id}?type=${type}${node.due.new ? '' : `&more=${extra}`}`)}>
                  {`Study only ${cardTypeLabel(type).toLowerCase()} cards`}
                </Button>
              )}
            </>
          )}
          {cards === null ? (
            <Skeleton height={160} radius={16} />
          ) : cards.length === 0 ? (
            <Card>
              <EmptyState compact icon={<Layers size={24} strokeWidth={1.75} color={c.fg3} />} title={filtered ? 'No matching cards' : 'No cards yet'} body={filtered ? 'Try changing the search or filters.' : deck.is_mine ? 'Add a card, or move decks in here from their own page.' : undefined} />
            </Card>
          ) : (
            <Card flush>
              {cards.map((card, i) => {
                const state = cardState(card);
                return (
                  <ListRow
                    key={card.id}
                    title={card.front.replace(/\s+/g, ' ')}
                    titleLines={2}
                    subtitle={card.back.replace(/\s+/g, ' ')}
                    trailing={
                      <T size={12} mono={/\d/.test(state)} tone={state === 'Suspended' ? 'onIncorrect' : 'fg3'}>
                        {state}
                      </T>
                    }
                    divider={i < cards.length - 1}
                    onPress={() => openCard(card)}
                  />
                );
              })}
            </Card>
          )}
          {more && (
            <Button
              variant="ghost"
              fullWidth
              loading={loadingMore}
              onPress={async () => {
                setLoadingMore(true);
                await load(page + 1, search);
                setLoadingMore(false);
              }}
            >
              Show more
            </Button>
          )}
        </>
      )}

      <H2>Options</H2>
      <Card flush>
        <ListRow title="Statistics" subtitle="Retention, intervals and forecast for this deck" chevron divider onPress={() => router.push(`/stats?deck=${deck.id}`)} />
        {(deck.is_mine || deck.is_saved) && (
          <>
            <ListRow title="Rename" subtitle={deck.is_mine ? undefined : 'Shared deck: the new name is just for you'} chevron divider onPress={() => setRenaming(deck)} />
            <ListRow title="Move to folder" subtitle="Organise your library" chevron divider onPress={() => setMoving(deck)} />
          </>
        )}
        {deck.is_mine && deck.kind !== 'mistakes' && <ListRow title="New sub-deck" subtitle="A deck inside this one" chevron divider onPress={() => setSubDeck(true)} />}
        {deck.is_mine && !deck.parent_id && deck.kind !== 'mistakes' && (
          <ListRow
            title="Share with everyone"
            subtitle={deck.is_public ? 'Friends can add it from Browse decks' : 'Only you can see it'}
            divider
            trailing={
              <Toggle
                value={deck.is_public}
                onChange={async (v) => {
                  if (await attempt(() => setDeckPublic(scope.filter((n) => n.deck.is_mine).map((n) => n.deck.id), v), 'Could not update')) {
                    await reload();
                    toast(v ? 'Shared: friends can add it from Browse decks' : 'Now private');
                  }
                }}
              />
            }
          />
        )}
        <ListRow title="Export for Anki" subtitle={busy === 'export' ? 'Preparing…' : 'Text file with every card'} chevron divider onPress={onExport} />
        <ListRow title="Reset progress" subtitle="Make every card new again" chevron divider={deck.is_mine || deck.is_saved} onPress={onReset} />
        {deck.is_mine ? (
          <ListRow title={folder ? 'Delete folder' : 'Delete deck'} subtitle={folder ? 'Removes everything inside it' : 'Removes the deck and its cards'} chevron onPress={onDelete} />
        ) : deck.is_saved ? (
          <ListRow title="Remove from library" subtitle="You can add it again later" chevron onPress={onRemove} />
        ) : null}
      </Card>

      <Sheet
        open={open !== null}
        onClose={() => setOpen(null)}
        title="Card"
        footer={
          open && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Button
                variant="secondary"
                style={{ flexGrow: 1 }}
                onPress={async () => {
                  if (await attempt(() => setSuspended(open.id, !openSuspended), 'Could not update')) {
                    toast(openSuspended ? 'Card is back in rotation' : 'Card suspended');
                    setOpen(null);
                    load(0, search);
                    reload();
                  }
                }}
              >
                {openSuspended ? 'Unsuspend' : 'Suspend'}
              </Button>
              {openDeckMine && (
                <>
                  <Button
                    variant="secondary"
                    style={{ flexGrow: 1 }}
                    onPress={() => {
                      setEditing(open);
                      setOpen(null);
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="danger"
                    style={{ flexGrow: 1 }}
                    onPress={async () => {
                      if (!(await confirm('Delete card?', 'This removes it for good.', 'Delete'))) return;
                      if (await attempt(() => deleteCard(open.id), 'Could not delete')) {
                        setOpen(null);
                        load(0, search);
                        reload();
                      }
                    }}
                  >
                    Delete
                  </Button>
                </>
              )}
            </View>
          )
        }
      >
        {open && (
          <>
            <SegmentedControl
              value={side}
              onChange={setSide}
              options={[
                { value: 'front', label: 'Question' },
                { value: 'back', label: 'Answer' },
              ]}
            />
            <View style={{ height: 320 }}>
              <CardView card={{ ...open, css: openCss, tags: [], review: null }} side={side} />
            </View>
            <T size={13} tone="fg3">
              {`${cardState(open)}${open.card_reviews?.[0]?.lapses ? ` · forgotten ${open.card_reviews[0].lapses}×` : ''}`}
            </T>
          </>
        )}
      </Sheet>
      <RenameDeckSheet deck={renaming} onClose={() => setRenaming(null)} />
      <MoveDeckSheet deck={moving} onClose={() => setMoving(null)} />
      <CreateDeckSheet open={subDeck} onClose={() => setSubDeck(false)} parentId={deck.id} onCreated={(nid) => router.push(`/deck/${nid}`)} />
      <CardEditorSheet open={adding} onClose={() => setAdding(false)} deckId={deck.id} onSaved={() => load(0, search)} />
      <CardEditorSheet open={editing !== null} onClose={() => setEditing(null)} editing={editing} onSaved={() => load(0, search)} />
    </Page>
  );
}
