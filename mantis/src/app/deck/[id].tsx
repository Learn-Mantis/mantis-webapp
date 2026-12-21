import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Layers, Search } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Platform, View } from 'react-native';
import { DueCounts } from '@/components/flashcards/DueCounts';
import { CardEditorSheet, CreateDeckSheet, MoveDeckSheet, RenameDeckSheet } from '@/components/flashcards/sheets';
import { Button, Toggle } from '@/components/ui/controls';
import { TextField } from '@/components/ui/Field';
import { Page, TopBar } from '@/components/ui/Page';
import { Sheet } from '@/components/ui/Sheet';
import { Card, EmptyState, H2, ListRow } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import {
  deleteCard,
  deleteDeck,
  flattenTree,
  listCards,
  removeDeck,
  resetDeckProgress,
  setDeckPublic,
  setSuspended,
  type CardRow,
  type DeckRow,
} from '@/features/flashcards/api';
import { useFlashcards } from '@/features/flashcards/store';
import { subjectName } from '@/lib/config/subjects';
import { useTheme } from '@/lib/theme';

function confirm(title: string, body: string, yes: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${body}`));
  return new Promise((resolve) =>
    Alert.alert(title, body, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: yes, style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

function stripHtml(s: string) {
  return s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

export default function DeckScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const toast = useToast();
  const { tree, reload } = useFlashcards();
  const node = useMemo(() => flattenTree(tree).find((n) => n.deck.id === id), [tree, id]);
  const deck = node?.deck;

  const [search, setSearch] = useState('');
  const [cards, setCards] = useState<CardRow[] | null>(null);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(true);
  const [open, setOpen] = useState<CardRow | null>(null);
  const [editing, setEditing] = useState<CardRow | null>(null);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<DeckRow | null>(null);
  const [moving, setMoving] = useState<DeckRow | null>(null);
  const [subDeck, setSubDeck] = useState(false);

  const load = useCallback(
    async (p: number, q: string) => {
      if (!id) return;
      const list = await listCards(id, q, p, 50);
      setCards((cur) => (p === 0 ? list : [...(cur ?? []), ...list]));
      setMore(list.length === 50);
      setPage(p);
    },
    [id],
  );

  useEffect(() => {
    const t = setTimeout(() => load(0, search).catch(() => setCards([])), 250);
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
        <TopBar onBack={() => router.back()} title="Deck" />
        <Card>
          <EmptyState compact icon={<Layers size={24} strokeWidth={1.75} color={c.fg3} />} title="Deck not found" body="It may have been removed from your library." />
        </Card>
      </Page>
    );
  }

  const dueTotal = node.due.new + node.due.learn + node.due.review;

  async function onDelete() {
    if (!deck) return;
    if (!(await confirm(`Delete “${deck.title}”?`, 'This deletes the deck and its cards for good.', 'Delete'))) return;
    try {
      await deleteDeck(deck.id);
      await reload();
      router.back();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not delete', 'error');
    }
  }

  async function onRemove() {
    if (!deck) return;
    if (!(await confirm(`Remove “${deck.title}”?`, 'It leaves your library. Your progress is kept if you add it again.', 'Remove'))) return;
    await removeDeck(deck.id);
    await reload();
    router.back();
  }

  async function onReset() {
    if (!deck) return;
    if (!(await confirm('Reset progress?', 'Every card in this deck becomes new again. Your review history stays in your stats.', 'Reset'))) return;
    await resetDeckProgress(deck.id);
    await reload();
    toast('Progress reset');
  }

  return (
    <Page focus>
      <TopBar onBack={() => router.back()} title={deck.title} subtitle={deck.subject ? subjectName(deck.subject) : undefined} />

      <Card style={{ gap: 16, padding: 20 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
          {(
            [
              ['New', node.due.new, c.onInfo],
              ['Learning', node.due.learn, c.onIncorrect],
              ['To review', node.due.review, c.onCorrect],
            ] as const
          ).map(([label, n, col]) => (
            <View key={label} style={{ alignItems: 'center', gap: 2 }}>
              <T size={28} lh={32} mono color={n ? col : c.fg4}>
                {n}
              </T>
              <T size={13} tone="fg3">
                {label}
              </T>
            </View>
          ))}
        </View>
        <Button size="lg" fullWidth disabled={dueTotal === 0} onPress={() => router.push(`/study/${deck.id}`)}>
          {dueTotal ? 'Study' : 'Nothing due today'}
        </Button>
        <Button variant="ghost" fullWidth onPress={() => router.push(`/study/${deck.id}?mode=all`)}>
          Review the whole deck
        </Button>
        {deck.description ? (
          <T size={14} tone="fg3">
            {deck.description}
          </T>
        ) : null}
      </Card>

      {node.children.length > 0 && (
        <>
          <H2>Sub-decks</H2>
          <Card flush>
            {flattenTree(node.children).map((n, i, all) => (
              <ListRow
                key={n.deck.id}
                indent={n.depth - node.depth - 1}
                title={n.deck.title}
                subtitle={`${n.cards} cards`}
                trailing={<DueCounts due={n.due} />}
                chevron
                divider={i < all.length - 1}
                onPress={() => router.push(`/deck/${n.deck.id}`)}
              />
            ))}
          </Card>
        </>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
        <T size={15} weight={600}>
          {`Cards · ${node.cards}`}
        </T>
        {deck.is_mine && (
          <Button size="sm" variant="secondary" onPress={() => setAdding(true)}>
            Add card
          </Button>
        )}
      </View>
      <TextField label="Search this deck" placeholder="Question or answer text" value={search} onChangeText={setSearch} leading={<Search size={18} strokeWidth={1.75} color={c.fg3} />} />
      {cards && cards.length === 0 ? (
        <Card>
          <EmptyState compact icon={<Layers size={24} strokeWidth={1.75} color={c.fg3} />} title={search ? 'No matching cards' : 'No cards in this deck'} body={node.children.length && !search ? 'Its cards are in the sub-decks above.' : undefined} />
        </Card>
      ) : (
        <Card flush>
          {(cards ?? []).map((card, i) => (
            <ListRow
              key={card.id}
              title={stripHtml(card.front) || '(image card)'}
              subtitle={stripHtml(card.back)}
              chevron
              divider={i < (cards?.length ?? 0) - 1}
              onPress={() => setOpen(card)}
            />
          ))}
        </Card>
      )}
      {more && cards && cards.length > 0 && (
        <Button variant="ghost" fullWidth onPress={() => load(page + 1, search)}>
          Show more
        </Button>
      )}

      <H2>Deck</H2>
      <Card flush>
        <ListRow title="Statistics" subtitle="Retention, intervals, forecast for this deck" chevron divider onPress={() => router.push(`/stats?deck=${deck.id}`)} />
        <ListRow title="Rename" subtitle={deck.is_mine ? deck.title : 'Shared deck: the new name is just for you'} chevron divider onPress={() => setRenaming(deck)} />
        {(deck.is_mine || deck.is_saved) && (
          <ListRow title="Move to folder" subtitle="Organise your library" chevron divider onPress={() => setMoving(deck)} />
        )}
        {deck.is_mine && <ListRow title="New sub-deck" subtitle="A deck inside this one" chevron divider onPress={() => setSubDeck(true)} />}
        {deck.is_mine && !deck.parent_id && deck.kind !== 'mistakes' && (
          <ListRow
            title="Share with everyone"
            subtitle={deck.is_public ? 'Friends can add it from Browse decks' : 'Only you can see it'}
            divider
            trailing={
              <Toggle
                value={deck.is_public}
                onChange={async (v) => {
                  try {
                    await setDeckPublic(deck.id, v);
                    await reload();
                    toast(v ? 'Shared: friends can add it from Browse decks' : 'Now private');
                  } catch (e) {
                    toast(e instanceof Error ? e.message : 'Could not update', 'error');
                  }
                }}
              />
            }
          />
        )}
        <ListRow title="Reset progress" subtitle="Make every card new again" chevron divider onPress={onReset} />
        {deck.is_mine ? (
          <ListRow title="Delete deck" subtitle="Removes the deck and its cards" chevron onPress={onDelete} />
        ) : (
          <ListRow title="Remove from library" subtitle={deck.is_official ? 'Shared Mantis deck' : 'Shared deck'} chevron onPress={onRemove} />
        )}
      </Card>

      <Sheet
        open={open !== null}
        onClose={() => setOpen(null)}
        title="Card"
        footer={
          open && (
            <>
              <Button
                variant="secondary"
                fullWidth
                onPress={async () => {
                  await setSuspended(open.id, false);
                  toast('Card will be shown again');
                  setOpen(null);
                  reload();
                }}
              >
                Unsuspend
              </Button>
              <Button
                variant="ghost"
                fullWidth
                onPress={async () => {
                  await setSuspended(open.id, true);
                  toast('Card suspended');
                  setOpen(null);
                  reload();
                }}
              >
                Suspend
              </Button>
              {deck.is_mine && (
                <>
                  <Button variant="secondary" fullWidth onPress={() => (setEditing(open), setOpen(null))}>
                    Edit
                  </Button>
                  <Button
                    variant="danger"
                    fullWidth
                    onPress={async () => {
                      if (!(await confirm('Delete card?', 'This removes it for good.', 'Delete'))) return;
                      await deleteCard(open.id);
                      setOpen(null);
                      load(0, search);
                      reload();
                    }}
                  >
                    Delete card
                  </Button>
                </>
              )}
            </>
          )
        }
      >
        {open && (
          <View style={{ gap: 12 }}>
            <T size={17} lh={26}>
              {stripHtml(open.front)}
            </T>
            <View style={{ borderRadius: 16, borderWidth: 1, borderColor: c.correctLine, backgroundColor: c.correct, paddingHorizontal: 16, paddingVertical: 12 }}>
              <T size={15}>{stripHtml(open.back)}</T>
            </View>
            {open.clinical_pearl ? (
              <T size={14} tone="fg3">
                {open.clinical_pearl}
              </T>
            ) : null}
          </View>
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
