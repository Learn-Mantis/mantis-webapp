import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ArrowDownUp, BarChart3, ChevronsDownUp, ChevronsUpDown, FolderPlus, Layers, Library, NotebookPen, Plus, Settings2, SquarePlus, Target, type LucideIcon } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { DeckList } from '@/components/flashcards/DeckList';
import { GoalCard } from '@/components/flashcards/GoalCard';
import { CardEditorSheet, CatalogSheet, CreateDeckSheet } from '@/components/flashcards/sheets';
import { Button, Chip, IconButton, Tabs } from '@/components/ui/controls';
import { Page, TopBar } from '@/components/ui/Page';
import { Sheet } from '@/components/ui/Sheet';
import { Card, EmptyState, ListRow, Skeleton } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { deleteCard, listCards, type CardRow } from '@/features/flashcards/api';
import { useFlashcards } from '@/features/flashcards/store';
import { subjectName } from '@/lib/config/subjects';
import { useTheme } from '@/lib/theme';

type Tab = 'decks' | 'mistakes';
type Menu = 'add' | 'deck' | 'folder' | 'card' | 'browse' | null;

export default function FlashcardsScreen() {
  const { c } = useTheme();
  const toast = useToast();
  const params = useLocalSearchParams<{ tab?: string; at?: string }>();
  const { tree, rows, ready, error, offline, reload, collapsed, setAllCollapsed } = useFlashcards();
  const [tab, setTab] = useState<Tab>(params.tab === 'mistakes' ? 'mistakes' : 'decks');
  const [menu, setMenu] = useState<Menu>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [mistakeCards, setMistakes] = useState<CardRow[]>([]);
  const [mistakeOpen, setMistakeOpen] = useState<CardRow | null>(null);
  const [subject, setSubject] = useState('all');

  // Home links here with ?tab=mistakes&at=<time> while this tab may already be mounted.
  const link = `${params.tab}:${params.at}`;
  const [lastLink, setLastLink] = useState(link);
  if (link !== lastLink) {
    setLastLink(link);
    if (params.tab === 'mistakes') setTab('mistakes');
  }

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  const mistakeDeck = rows.find((d) => d.kind === 'mistakes' && d.is_mine);
  const mistakeId = mistakeDeck?.id;
  const mistakeCount = mistakeDeck?.card_count;
  useEffect(() => {
    if (mistakeId && mistakeCount) listCards([mistakeId], {}, 0, 500).then(setMistakes).catch(() => {});
  }, [mistakeId, mistakeCount]);
  const mistakes = mistakeCount ? mistakeCards : [];

  const library = tree.filter((n) => n.deck.kind !== 'mistakes');
  const nested = library.some((n) => n.children.length > 0);
  const mistakeSubjects = [...new Set(mistakes.map((m) => m.subject).filter(Boolean))] as string[];
  const shownMistakes = subject === 'all' || !mistakeSubjects.includes(subject) ? mistakes : mistakes.filter((m) => m.subject === subject);

  async function refresh() {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }

  const icon = (I: LucideIcon) => <I size={18} strokeWidth={1.75} color={c.fg2} />;

  return (
    <Page refreshing={refreshing} onRefresh={refresh}>
      <TopBar
        large
        title="Flashcards"
        actions={
          <>
            <IconButton label="Goals & schedule" onPress={() => router.push('/goals')}>
              <Target size={20} strokeWidth={1.75} color={c.fg2} />
            </IconButton>
            <IconButton label="Statistics" onPress={() => router.push('/stats')}>
              <BarChart3 size={20} strokeWidth={1.75} color={c.fg2} />
            </IconButton>
            <IconButton label="Add" onPress={() => setMenu('add')}>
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
          { value: 'mistakes', label: 'Mistakes', count: mistakeDeck?.card_count ?? 0 },
        ]}
      />

      {tab === 'decks' ? (
        <>
          {offline && (
            <T size={13} tone="fg3" align="center">
              You’re offline. Downloaded decks still work, and your answers sync later.
            </T>
          )}
          <GoalCard />
          {error && !library.length ? (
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
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 }}>
                <T size={15} weight={600}>
                  Your decks
                </T>
                {nested && (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={collapsed.size ? <ChevronsUpDown size={16} strokeWidth={1.75} color={c.fg2} /> : <ChevronsDownUp size={16} strokeWidth={1.75} color={c.fg2} />}
                    onPress={() => setAllCollapsed(collapsed.size === 0)}
                  >
                    {collapsed.size ? 'Expand all' : 'Collapse all'}
                  </Button>
                )}
              </View>
              <DeckList nodes={library} />
            </>
          ) : (
            <Card>
              <EmptyState
                compact
                icon={<Layers size={24} strokeWidth={1.75} color={c.fg3} />}
                title="No decks yet"
                body="Add a shared deck or create your own."
                action={<Button onPress={() => setMenu('browse')}>Browse decks</Button>}
              />
            </Card>
          )}
        </>
      ) : (
        <>
          {mistakeSubjects.length > 1 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {['all', ...mistakeSubjects].map((s) => (
                <Chip key={s} active={subject === s} onPress={() => setSubject(s)}>
                  {s === 'all' ? 'All' : subjectName(s)}
                </Chip>
              ))}
            </View>
          )}
          {shownMistakes.length && mistakeDeck ? (
            <>
              <Button fullWidth onPress={() => router.push(`/study/${mistakeDeck.id}`)}>
                Study due mistakes
              </Button>
              <Button variant="secondary" fullWidth onPress={() => router.push(`/study/${mistakeDeck.id}?mode=practice`)}>
                {`Practise all ${mistakes.length}`}
              </Button>
              <Card flush>
                {shownMistakes.map((m, i) => (
                  <ListRow key={m.id} title={m.front} titleLines={2} subtitle={m.subject ? subjectName(m.subject) : 'Battle'} chevron divider={i < shownMistakes.length - 1} onPress={() => setMistakeOpen(m)} />
                ))}
              </Card>
            </>
          ) : (
            <Card>
              <EmptyState
                compact
                icon={<NotebookPen size={24} strokeWidth={1.75} color={c.fg3} />}
                title="No mistakes here"
                body="Questions you get wrong in battles can be saved here from the results."
                action={
                  <Button variant="secondary" onPress={() => router.push('/battle/new')}>
                    Start a battle
                  </Button>
                }
              />
            </Card>
          )}
        </>
      )}

      <Sheet open={menu === 'add'} onClose={() => setMenu(null)} title="Add">
        <Card flush>
          {(
            [
              [Library, 'Browse decks', 'Shared decks for everyone', () => setMenu('browse')],
              [SquarePlus, 'New deck', 'Start an empty deck', () => setMenu('deck')],
              [FolderPlus, 'New folder', 'Group decks together', () => setMenu('folder')],
              [Plus, 'New card', 'Add a card to one of your decks', () => setMenu('card')],
              [ArrowDownUp, 'Import cards', 'Anki .apkg, text export, CSV or paste', () => router.push('/import')],
              [Settings2, 'Study options', 'Daily limits, steps, intervals', () => router.push('/flashcard-settings')],
            ] as const
          ).map(([I, title, sub, on], i) => (
            <ListRow
              key={title}
              icon={icon(I)}
              title={title}
              subtitle={sub}
              chevron
              divider={i < 5}
              onPress={() => {
                setMenu(null);
                on();
              }}
            />
          ))}
        </Card>
      </Sheet>

      <Sheet
        open={mistakeOpen !== null}
        onClose={() => setMistakeOpen(null)}
        title="Mistake"
        footer={
          mistakeOpen && (
            <Button
              variant="ghost"
              fullWidth
              onPress={async () => {
                try {
                  await deleteCard(mistakeOpen.id);
                  setMistakes((l) => l.filter((m) => m.id !== mistakeOpen.id));
                  setMistakeOpen(null);
                  reload();
                } catch {
                  toast('Could not remove it', 'error');
                }
              }}
            >
              Remove from notebook
            </Button>
          )
        }
      >
        {mistakeOpen && (
          <View style={{ gap: 12 }}>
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

      <CreateDeckSheet open={menu === 'deck'} onClose={() => setMenu(null)} onCreated={(id) => router.push(`/deck/${id}`)} />
      <CreateDeckSheet open={menu === 'folder'} onClose={() => setMenu(null)} folder />
      <CardEditorSheet open={menu === 'card'} onClose={() => setMenu(null)} />
      <CatalogSheet open={menu === 'browse'} onClose={() => setMenu(null)} />
    </Page>
  );
}
