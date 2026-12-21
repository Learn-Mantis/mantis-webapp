import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Check, Search } from 'lucide-react-native';
import { Button } from '@/components/ui/controls';
import { ChoiceCard, Picker, TextField } from '@/components/ui/Field';
import { Sheet } from '@/components/ui/Sheet';
import { Card, EmptyState } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import {
  addCards,
  catalog,
  createDeck,
  flattenTree,
  moveDeck,
  renameDeck,
  saveDeck,
  updateCard,
  type CardRow,
  type CatalogDeck,
  type DeckRow,
} from '@/features/flashcards/api';
import { useFlashcards } from '@/features/flashcards/store';
import { SUBJECTS, subjectName } from '@/lib/config/subjects';
import { useTheme } from '@/lib/theme';

const SUBJECT_OPTIONS = SUBJECTS.map((s) => ({ value: s.code, label: s.name }));

export function CreateDeckSheet({
  open,
  onClose,
  onCreated,
  parentId,
  folder,
}: {
  open: boolean;
  onClose: () => void;
  onCreated?: (id: string) => void;
  /** Create it inside this deck / folder. */
  parentId?: string | null;
  /** A folder: a deck that holds other decks. */
  folder?: boolean;
}) {
  const toast = useToast();
  const { reload } = useFlashcards();
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState(SUBJECTS[0].code);
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  async function create() {
    if (!title.trim()) return toast('Give the deck a name', 'error');
    setSaving(true);
    try {
      const id = await createDeck({ title, subject: folder ? null : subject, description, parentId });
      toast(folder ? 'Folder created' : 'Deck created');
      setTitle('');
      setDescription('');
      await reload();
      onClose();
      onCreated?.(id);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not create the deck', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={folder ? 'New folder' : parentId ? 'New sub-deck' : 'New deck'}
      footer={
        <Button size="lg" fullWidth loading={saving} onPress={create}>
          {folder ? 'Create folder' : 'Create deck'}
        </Button>
      }
    >
      <TextField label="Name" placeholder={folder ? 'e.g. Second year' : 'e.g. Antimicrobials — high-yield'} value={title} onChangeText={setTitle} autoFocus />
      {!folder && <Picker label="Subject" value={subject} options={SUBJECT_OPTIONS} onChange={setSubject} />}
      <TextField label="Description (optional)" value={description} onChangeText={setDescription} />
      {folder && (
        <T size={13} tone="fg3">
          Put decks in it from each deck’s page (Move). Studying a folder studies everything inside.
        </T>
      )}
    </Sheet>
  );
}

/** Add a card to one of your decks, or edit an existing card. */
export function CardEditorSheet({
  open,
  onClose,
  deckId,
  editing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  deckId?: string;
  editing?: CardRow | null;
  onSaved?: () => void;
}) {
  const toast = useToast();
  const { rows, reload } = useFlashcards();
  const myDecks = rows.filter((d) => d.is_mine);
  const [picked, setPicked] = useState('');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [pearl, setPearl] = useState('');
  const [mnemonic, setMnemonic] = useState('');
  const [saving, setSaving] = useState(false);

  // Reset the form whenever the sheet opens for a different card.
  const seed = open ? (editing?.id ?? 'new') : null;
  const [lastSeed, setLastSeed] = useState<string | null>(null);
  if (seed !== lastSeed) {
    setLastSeed(seed);
    if (seed) {
      setFront(editing?.front ?? '');
      setBack(editing?.back ?? '');
      setPearl(editing?.clinical_pearl ?? '');
      setMnemonic(editing?.mnemonic ?? '');
    }
  }

  const target = picked || deckId || myDecks[0]?.id || '';

  async function save(another: boolean) {
    if (!front.trim() || !back.trim()) return toast('Fill in the question and the answer', 'error');
    setSaving(true);
    try {
      if (editing) {
        await updateCard(editing.id, { front, back, clinicalPearl: pearl, mnemonic, explanation: editing.explanation ?? undefined });
        toast('Card saved');
      } else {
        const deck = rows.find((d) => d.id === target);
        if (!deck) throw new Error('Choose a deck');
        await addCards(deck.id, [{ front, back, clinicalPearl: pearl, mnemonic, subject: deck.subject ?? undefined }]);
        toast('Card added');
      }
      setFront('');
      setBack('');
      setPearl('');
      setMnemonic('');
      reload();
      onSaved?.();
      if (!another || editing) onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing ? 'Edit card' : 'New card'}
      footer={
        <>
          <Button size="lg" fullWidth loading={saving} onPress={() => save(false)}>
            Save card
          </Button>
          {!editing && (
            <Button variant="ghost" fullWidth onPress={() => save(true)}>
              Save and add another
            </Button>
          )}
        </>
      }
    >
      {!editing && myDecks.length > 0 && (
        <Picker label="Deck" value={target} options={myDecks.map((d) => ({ value: d.id, label: d.title }))} onChange={setPicked} />
      )}
      {!editing && myDecks.length === 0 && (
        <T size={14} tone="fg3">
          Create a deck of your own first. Shared decks can only be changed by their uploader.
        </T>
      )}
      <TextField label="Question" multiline placeholder="e.g. Classic triad of normal pressure hydrocephalus?" value={front} onChangeText={setFront} />
      <TextField label="Answer" multiline placeholder="e.g. Gait apraxia, urinary incontinence, dementia" value={back} onChangeText={setBack} />
      <TextField label="Clinical pearl (optional)" value={pearl} onChangeText={setPearl} />
      <TextField label="Mnemonic (optional)" value={mnemonic} onChangeText={setMnemonic} />
    </Sheet>
  );
}

/** Shared decks anyone can add to their library. */
export function CatalogSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const toast = useToast();
  const { rows, reload } = useFlashcards();
  const [list, setList] = useState<CatalogDeck[] | null>(null);
  const [search, setSearch] = useState('');
  const installed = new Set(rows.map((d) => d.id));

  useEffect(() => {
    if (open) catalog().then(setList).catch(() => setList([]));
  }, [open]);

  const q = search.trim().toLowerCase();
  const shown = (list ?? []).filter((d) => !q || d.title.toLowerCase().includes(q) || subjectName(d.subject ?? '').toLowerCase().includes(q));

  async function add(d: CatalogDeck) {
    try {
      await saveDeck(d.id);
      await reload();
      toast(`Added “${d.title}”`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not add the deck', 'error');
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Browse decks">
      <TextField label="Search" placeholder="Subject or topic" value={search} onChangeText={setSearch} leading={<Search size={18} strokeWidth={1.75} color={c.fg3} />} />
      {list && shown.length === 0 ? (
        <EmptyState compact icon={<Search size={24} strokeWidth={1.75} color={c.fg3} />} title="No decks found" body={list.length ? 'Try another subject or topic.' : 'No shared decks have been uploaded yet.'} />
      ) : (
        shown.map((d) => (
          <Card key={d.id} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <T size={15} weight={600}>
                {d.title}
              </T>
              <T size={13} tone="fg3" style={{ marginTop: 2 }}>
                {d.subject ? `${subjectName(d.subject)} · ` : ''}
                {d.card_count} cards
              </T>
              {d.description ? (
                <T size={13} lh={19} tone="fg2" style={{ marginTop: 6 }} numberOfLines={3}>
                  {d.description}
                </T>
              ) : null}
            </View>
            {installed.has(d.id) ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 4 }}>
                <Check size={14} strokeWidth={2.5} color={c.onCorrect} />
                <T size={13} tone="onCorrect">
                  Added
                </T>
              </View>
            ) : (
              <Button size="sm" variant="secondary" onPress={() => add(d)}>
                Add
              </Button>
            )}
          </Card>
        ))
      )}
    </Sheet>
  );
}

export function RenameDeckSheet({ deck, onClose }: { deck: DeckRow | null; onClose: () => void }) {
  const toast = useToast();
  const { reload } = useFlashcards();
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);
  if ((deck?.id ?? null) !== lastId) {
    setLastId(deck?.id ?? null);
    setTitle(deck?.title ?? '');
  }

  async function save() {
    if (!deck) return;
    setSaving(true);
    try {
      await renameDeck(deck, title);
      await reload();
      toast('Renamed');
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not rename', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open={deck !== null}
      onClose={onClose}
      title="Rename"
      footer={
        <Button size="lg" fullWidth loading={saving} onPress={save}>
          Save
        </Button>
      }
    >
      <TextField label="Name" value={title} onChangeText={setTitle} autoFocus onSubmitEditing={save} />
      {deck && !deck.is_mine && (
        <T size={13} tone="fg3">
          {`This is a shared deck, so the new name is just for you. Everyone else still sees “${deck.original_title ?? deck.title}”.`}
        </T>
      )}
    </Sheet>
  );
}

/** Pick a folder (one of your decks) to move a deck into. */
export function MoveDeckSheet({ deck, onClose }: { deck: DeckRow | null; onClose: () => void }) {
  const toast = useToast();
  const { tree, reload } = useFlashcards();
  const [busy, setBusy] = useState(false);
  if (!deck) return <Sheet open={false} onClose={onClose} />;

  // Your decks, except this one and anything inside it.
  const all = flattenTree(tree);
  const self = all.find((n) => n.deck.id === deck.id);
  const inside = new Set(self ? flattenTree([self]).map((n) => n.deck.id) : [deck.id]);
  const targets = all.filter((n) => n.deck.is_mine && n.deck.kind !== 'mistakes' && !inside.has(n.deck.id));

  async function move(folderId: string | null) {
    if (!deck) return;
    setBusy(true);
    try {
      await moveDeck(deck, folderId);
      await reload();
      toast(folderId ? 'Moved' : 'Moved to the top level');
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not move', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title={`Move “${deck.title}”`}>
      <ChoiceCard title="Top level" subtitle="Not inside a folder" selected={!deck.parent_id} onPress={() => !busy && move(null)} />
      {targets.map((n) => (
        <ChoiceCard
          key={n.deck.id}
          title={`${'   '.repeat(n.depth)}${n.deck.title}`}
          subtitle={`${n.cards} cards`}
          selected={deck.parent_id === n.deck.id}
          onPress={() => !busy && move(n.deck.id)}
        />
      ))}
      {targets.length === 0 && (
        <T size={13} tone="fg3">
          Make a folder first (Flashcards → + → New folder). Decks can go inside your own folders and decks.
        </T>
      )}
    </Sheet>
  );
}
