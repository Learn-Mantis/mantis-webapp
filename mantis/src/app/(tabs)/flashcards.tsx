import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ArrowDownUp, BarChart3, FolderPlus, Layers, Library, NotebookPen, Plus, Settings2, SquarePlus } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { DueCounts } from '@/components/flashcards/DueCounts';
import { CardEditorSheet, CatalogSheet, CreateDeckSheet } from '@/components/flashcards/sheets';
import { Button, Chip, IconButton, Tabs } from '@/components/ui/controls';
import { Page, TopBar } from '@/components/ui/Page';
import { Sheet } from '@/components/ui/Sheet';
import { Card, EmptyState, ListRow, Skeleton } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { flattenTree, listCards, type CardRow } from '@/features/flashcards/api';
import { useFlashcards } from '@/features/flashcards/store';
import { subjectName } from '@/lib/config/subjects';
import { useTheme } from '@/lib/theme';

type Tab = 'decks' | 'mistakes';

export default function FlashcardsScreen() {
  const { c } = useTheme();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { tree, rows, totals, ready, error, reload } = useFlashcards();
  const [tab, setTab] = useState<Tab>(params.tab === 'mistakes' ? 'mistakes' : 'decks');
  const [menu, setMenu] = useState(false);
  const [createDeck, setCreateDeck] = useState(false);
  const [createFolder, setCreateFolder] = useState(false);
  const [addCard, setAddCard] = useState(false);
  const [browse, setBrowse] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [mistakeCards, setMistakes] = useState<CardRow[]>([]);
  const [mistakeOpen, setMistakeOpen] = useState<CardRow | null>(null);
  const [subject, setSubject] = useState('all');

  // Home links here with ?tab=mistakes while this tab may already be mounted.
  const [lastParam, setLastParam] = useState(params.tab);
  if (params.tab !== lastParam) {
    setLastParam(params.tab);
    if (params.tab === 'mistakes') setTab('mistakes');
  }

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  const mistakeDeck = rows.find((d) => d.kind === 'mistakes' && d.is_mine);
  useEffect(() => {
    if (mistakeDeck) listCards(mistakeDeck.id, '', 0, 200).then(setMistakes).catch(() => {});
  }, [mistakeDeck?.id, mistakeDeck?.card_count]); // eslint-disable-line react-hooks/exhaustive-deps
  const mistakes = mistakeDeck ? mistakeCards : [];

  const library = useMemo(() => flattenTree(tree.filter((n) => n.deck.kind !== 'mistakes')), [tree]);
  const totalDue = totals.new + totals.learn + totals.review;
  const mistakeSubjects = [...new Set(mistakes.map((m) => m.subject).filter(Boolean))] as string[];
  const shownMistakes = subject === 'all' ? mistakes : mistakes.filter((m) => m.subject === subject);

  async function refresh() {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }

  const icon = (I: typeof Layers) => <I size={18} strokeWidth={1.75} color={c.fg2} />;

  return (
    <Page refreshing={refreshing} onRefresh={refresh}>
      <TopBar
        large
        title="Flashcards"
        actions={
          <>
            <IconButton label="Stats" onPress={() => router.push('/stats')}>
              <BarChart3 size={20} strokeWidth={1.75} color={c.fg2} />
            </IconButton>
            <IconButton label="Add" onPress={() => setMenu(true)}>
              <Plus size={20} strokeWidth={1.75} color={c.fg2} />
            </IconButton>
          </>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'decks', label: 'Decks' },
          { value: 'mistakes', label: 'Mistakes', count: mistakes.length },
        ]}
      />

      {tab === 'decks' ? (
        <>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 16, padding: 20 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <T size={28} lh={32} mono tracking={-0.8}>
                {ready ? totalDue : '–'}
              </T>
              <T size={13} tone="fg3">
                cards to study today
              </T>
              {ready && totalDue > 0 && (
                <View style={{ marginTop: 6 }}>
                  <DueCounts due={totals} />
                </View>
              )}
            </View>
            <Button onPress={() => router.push('/study/all')} disabled={!ready || totalDue === 0}>
              {totalDue ? 'Study now' : 'All caught up'}
            </Button>
          </Card>

          {error ? (
            <Card>
              <EmptyState compact icon={<Layers size={24} strokeWidth={1.75} color={c.fg3} />} title="Couldn’t load your decks" body={error} action={<Button onPress={refresh}>Try again</Button>} />
            </Card>
          ) : !ready ? (
            <Card style={{ gap: 14 }}>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} height={36} radius={10} />
              ))}
            </Card>
          ) : library.length ? (
            <Card flush>
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 6, paddingHorizontal: 16, paddingTop: 10, paddingRight: 50 }}>
                {['New', 'Learn', 'Due'].map((h) => (
                  <T key={h} size={11} tone="fg4" style={{ minWidth: 26, textAlign: 'right' }}>
                    {h}
                  </T>
                ))}
              </View>
              {library.map((n, i) => (
                <ListRow
                  key={n.deck.id}
                  indent={n.depth}
                  icon={n.depth === 0 ? icon(Layers) : undefined}
                  title={n.deck.title}
                  subtitle={`${n.cards} ${n.cards === 1 ? 'card' : 'cards'}${n.deck.is_official ? ' · Mantis' : ''}`}
                  trailing={<DueCounts due={n.due} />}
                  chevron
                  divider={i < library.length - 1}
                  onPress={() => router.push(`/deck/${n.deck.id}`)}
                />
              ))}
            </Card>
          ) : (
            <Card>
              <EmptyState
                compact
                icon={<Layers size={24} strokeWidth={1.75} color={c.fg3} />}
                title="No decks yet"
                body="Add a shared deck or create your own."
                action={<Button onPress={() => setBrowse(true)}>Browse decks</Button>}
              />
            </Card>
          )}
        </>
      ) : (
        <>
          {mistakeSubjects.length > 1 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Chip active={subject === 'all'} onPress={() => setSubject('all')}>
                All
              </Chip>
              {mistakeSubjects.map((s) => (
                <Chip key={s} active={subject === s} onPress={() => setSubject(s)}>
                  {subjectName(s)}
                </Chip>
              ))}
            </View>
          )}
          {shownMistakes.length && mistakeDeck ? (
            <>
              <Button variant="secondary" fullWidth onPress={() => router.push(`/study/${mistakeDeck.id}?mode=all`)}>
                {`Study ${shownMistakes.length} ${shownMistakes.length === 1 ? 'mistake' : 'mistakes'}`}
              </Button>
              <Card flush>
                {shownMistakes.map((m, i) => (
                  <ListRow
                    key={m.id}
                    title={m.front}
                    subtitle={m.subject ? subjectName(m.subject) : 'Battle'}
                    chevron
                    divider={i < shownMistakes.length - 1}
                    onPress={() => setMistakeOpen(m)}
                  />
                ))}
              </Card>
            </>
          ) : (
            <Card>
              <EmptyState
                compact
                icon={<NotebookPen size={24} strokeWidth={1.75} color={c.fg3} />}
                title="No mistakes here"
                body="Questions you get wrong in battles can be saved here from the review."
              />
            </Card>
          )}
        </>
      )}

      <Sheet open={menu} onClose={() => setMenu(false)} title="Add">
        <Card flush>
          {[
            { I: Library, title: 'Browse decks', sub: 'Shared decks for everyone', on: () => setBrowse(true) },
            { I: SquarePlus, title: 'New deck', sub: 'Start an empty deck', on: () => setCreateDeck(true) },
            { I: FolderPlus, title: 'New folder', sub: 'Group decks together', on: () => setCreateFolder(true) },
            { I: Plus, title: 'New card', sub: 'Add a card to one of your decks', on: () => setAddCard(true) },
            { I: ArrowDownUp, title: 'Import cards', sub: 'Anki .apkg, text export, CSV or paste', on: () => router.push('/import') },
            { I: Settings2, title: 'Study options', sub: 'Daily limits, steps, reminders', on: () => router.push('/flashcard-settings') },
          ].map((a, i, all) => (
            <ListRow
              key={a.title}
              icon={icon(a.I)}
              title={a.title}
              subtitle={a.sub}
              chevron
              divider={i < all.length - 1}
              onPress={() => {
                setMenu(false);
                a.on();
              }}
            />
          ))}
        </Card>
      </Sheet>

      <Sheet open={mistakeOpen !== null} onClose={() => setMistakeOpen(null)} title="Mistake">
        {mistakeOpen && (
          <View style={{ gap: 12, paddingBottom: 8 }}>
            <T size={17} lh={27}>
              {mistakeOpen.front}
            </T>
            <View style={{ borderRadius: 16, borderWidth: 1, borderColor: c.correctLine, backgroundColor: c.correct, paddingHorizontal: 16, paddingVertical: 12 }}>
              <T size={15}>{mistakeOpen.back}</T>
            </View>
            {mistakeOpen.explanation ? (
              <T size={15} lh={24} tone="fg2">
                {mistakeOpen.explanation}
              </T>
            ) : null}
          </View>
        )}
      </Sheet>

      <CreateDeckSheet open={createDeck} onClose={() => setCreateDeck(false)} onCreated={(id) => router.push(`/deck/${id}`)} />
      <CreateDeckSheet open={createFolder} onClose={() => setCreateFolder(false)} folder onCreated={(id) => router.push(`/deck/${id}`)} />
      <CardEditorSheet open={addCard} onClose={() => setAddCard(false)} />
      <CatalogSheet open={browse} onClose={() => setBrowse(false)} />
    </Page>
  );
}
