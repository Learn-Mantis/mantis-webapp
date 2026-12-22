import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { FileArchive, Upload } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import { Button, SegmentedControl, Toggle } from '@/components/ui/controls';
import { Picker, TextField } from '@/components/ui/Field';
import { Page, TopBar } from '@/components/ui/Page';
import { Card, ProgressBar } from '@/components/ui/surfaces';
import { T } from '@/components/ui/Text';
import { useToast } from '@/components/ui/toast';
import { createDeck, flattenTree, importCards } from '@/features/flashcards/api';
import type { ApkgContent } from '@/features/flashcards/apkg';
import { importApkg, parseApkg, type ImportProgress } from '@/features/flashcards/apkg-import';
import { useFlashcards } from '@/features/flashcards/store';
import { parseAnkiText } from '@/features/flashcards/text-import';
import { SUBJECTS } from '@/lib/config/subjects';
import { useTheme } from '@/lib/theme';

const EXAMPLE = 'Antidote for heparin?\tProtamine sulfate\nAntidote for warfarin?\tVitamin K1 + 4F-PCC';
const SUBJECT_OPTIONS = [{ value: '', label: 'None' }, ...SUBJECTS.map((s) => ({ value: s.code, label: s.name }))];
const STAGE: Record<ImportProgress['stage'], string> = {
  media: 'Uploading images and audio',
  decks: 'Creating decks',
  cards: 'Saving cards',
  done: 'Done',
};

async function readBytes(asset: DocumentPicker.DocumentPickerAsset): Promise<Uint8Array> {
  if (Platform.OS === 'web' && asset.file) return new Uint8Array(await asset.file.arrayBuffer());
  return new Uint8Array(await new File(asset.uri).arrayBuffer());
}

async function readText(asset: DocumentPicker.DocumentPickerAsset): Promise<string> {
  if (Platform.OS === 'web' && asset.file) return asset.file.text();
  return new File(asset.uri).text();
}

export default function ImportScreen() {
  const { c } = useTheme();
  const toast = useToast();
  const { tree, reload } = useFlashcards();
  const [mode, setMode] = useState<'apkg' | 'text'>('apkg');
  const [text, setText] = useState('');
  const [apkg, setApkg] = useState<ApkgContent | null>(null);
  const [fileName, setFileName] = useState('');
  const [reading, setReading] = useState(false);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [folder, setFolder] = useState('');
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);

  const parsed = useMemo(() => (text.trim() ? parseAnkiText(text) : []), [text]);
  const folders = useMemo(
    () => [
      { value: '', label: 'Top level' },
      ...flattenTree(tree)
        .filter((n) => n.deck.is_mine && n.deck.kind !== 'mistakes')
        .map((n) => ({ value: n.deck.id, label: `${'   '.repeat(n.depth)}${n.deck.title}` })),
    ],
    [tree],
  );
  const roots = apkg ? apkg.decks.filter((d) => !d.path.includes('::')) : [];

  async function pick() {
    const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.length) return;
    const asset = res.assets[0];
    const isApkg = /\.(apkg|colpkg)$/i.test(asset.name);
    try {
      if (isApkg) {
        setMode('apkg');
        setReading(true);
        setApkg(null);
        setFileName(asset.name);
        const content = await parseApkg(await readBytes(asset));
        if (!content.cards.length) throw new Error('No cards found in this deck');
        setApkg(content);
        setTitle(content.decks.find((d) => !d.path.includes('::'))?.path ?? asset.name.replace(/\.[^.]+$/, ''));
      } else {
        setMode('text');
        setText(await readText(asset));
        if (!title) setTitle(asset.name.replace(/\.[^.]+$/, ''));
      }
    } catch (e) {
      toast(`Couldn’t read that file: ${e instanceof Error ? e.message : 'unknown error'}`, 'error');
    } finally {
      setReading(false);
    }
  }

  async function runApkg() {
    if (!apkg) return;
    setBusy(true);
    try {
      const id = await importApkg(
        apkg,
        { subject: subject || null, folderId: folder || null, share, rootTitle: roots.length === 1 ? title : undefined },
        setProgress,
      );
      await reload();
      toast(`Imported ${apkg.cards.length} cards`);
      router.replace(`/deck/${id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Import failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function runText() {
    if (!title.trim()) return toast('Give the deck a name', 'error');
    if (!parsed.length) return toast('No cards found. Each line needs a question and an answer.', 'error');
    setBusy(true);
    try {
      const id = await createDeck({ title, subject: subject || null, description: `Imported deck with ${parsed.length} cards`, parentId: folder || null });
      await importCards(id, subject, parsed, (done) => setProgress({ stage: 'cards', done, total: parsed.length }));
      await reload();
      toast(`“${title.trim()}” created with ${parsed.length} cards`);
      router.replace(`/deck/${id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Import failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page focus>
      <TopBar onBack={() => (router.canGoBack() ? router.back() : router.replace('/flashcards'))} title="Import cards" />
      <SegmentedControl
        value={mode}
        onChange={setMode}
        options={[
          { value: 'apkg', label: 'Anki deck (.apkg)' },
          { value: 'text', label: 'Text / CSV' },
        ]}
      />

      <Pressable onPress={pick} disabled={reading || busy}>
        <Card style={{ alignItems: 'center', gap: 6, paddingVertical: 22, borderStyle: 'dashed', borderColor: c.line3 }}>
          {reading ? <ActivityIndicator color={c.fg3} /> : mode === 'apkg' ? <FileArchive size={22} strokeWidth={1.75} color={c.fg3} /> : <Upload size={22} strokeWidth={1.75} color={c.fg3} />}
          <T size={14} weight={500}>
            {reading ? 'Reading the deck…' : fileName && mode === 'apkg' ? fileName : 'Choose a file'}
          </T>
          <T size={13} tone="fg3" align="center">
            {mode === 'apkg'
              ? 'An Anki deck export (.apkg or .colpkg). Images, audio, cloze and the deck’s styling come along.'
              : 'Anki “Notes in Plain Text” (.txt), .csv or .tsv'}
          </T>
        </Card>
      </Pressable>

      {mode === 'apkg' && apkg && (
        <Card style={{ gap: 10 }}>
          <T size={15} weight={600}>
            {`${apkg.cards.length.toLocaleString()} cards · ${apkg.decks.length} ${apkg.decks.length === 1 ? 'deck' : 'decks'} · ${apkg.media.size} media files`}
          </T>
          <View style={{ gap: 2 }}>
            {apkg.decks.slice(0, 12).map((d) => (
              <T key={d.path} size={13} tone="fg2" numberOfLines={1}>
                {`${'    '.repeat(d.path.split('::').length - 1)}${d.path.split('::').pop()}  ·  ${apkg.cards.filter((x) => x.deckPath === d.path).length}`}
              </T>
            ))}
            {apkg.decks.length > 12 && <T size={13} tone="fg3">{`+ ${apkg.decks.length - 12} more`}</T>}
          </View>
          {apkg.skippedSuspended > 0 && <T size={12} tone="fg3">{`${apkg.skippedSuspended} cards suspended in Anki were left out.`}</T>}
        </Card>
      )}

      {mode === 'text' && (
        <TextField
          label="Or paste cards"
          hint="One card per line: question, a tab (or ; or ,), then the answer. Cloze {{c1::…}} works too."
          multiline
          mono
          placeholder={EXAMPLE}
          value={text}
          onChangeText={setText}
          autoCapitalize="none"
          autoCorrect={false}
        />
      )}
      {mode === 'text' && text.trim() !== '' && (
        <T size={14} tone={parsed.length ? 'fg2' : 'onIncorrect'}>
          {parsed.length ? `${parsed.length} ${parsed.length === 1 ? 'card' : 'cards'} ready` : 'No cards found yet'}
        </T>
      )}

      {((mode === 'apkg' && apkg) || mode === 'text') && (
        <>
          {(mode === 'text' || roots.length === 1) && <TextField label="Deck name" value={title} onChangeText={setTitle} placeholder="e.g. Pharmacology — antidotes" />}
          <Picker label="Subject" value={subject} options={SUBJECT_OPTIONS} onChange={setSubject} />
          <Picker label="Put it in" value={folder} options={folders} onChange={setFolder} />
          {mode === 'apkg' && (
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <T size={15} weight={500}>
                  Share with everyone
                </T>
                <T size={13} tone="fg3">
                  Friends can add it from Browse decks. Their progress stays their own.
                </T>
              </View>
              <Toggle value={share} onChange={setShare} />
            </Card>
          )}
        </>
      )}

      {progress && busy && (
        <View style={{ gap: 6 }}>
          <T size={13} tone="fg2">{`${STAGE[progress.stage]} · ${progress.done}/${progress.total}`}</T>
          <ProgressBar progress={(progress.done / Math.max(1, progress.total)) * 100} />
        </View>
      )}

      {mode === 'apkg' ? (
        <Button size="lg" fullWidth loading={busy} disabled={!apkg || reading} onPress={runApkg}>
          {apkg ? `Import ${apkg.cards.length.toLocaleString()} cards` : 'Import deck'}
        </Button>
      ) : (
        <Button size="lg" fullWidth loading={busy} disabled={!parsed.length || !title.trim()} onPress={runText}>
          Import cards
        </Button>
      )}
      <T size={13} tone="fg3">
        Imported decks are yours: rename them, move them into folders, and share them from the deck page.
      </T>
    </Page>
  );
}
