/**
 * Uploads Anki decks to Supabase as shared Mantis decks.
 *
 *   npm run import:anki -- path/to/deck.apkg [options]
 *   npm run import:anki -- path/to/notes.txt --title "Pharmacology" [options]
 *
 * Options:
 *   --subject <code>      subject code (anatomy, pharmacology, …); guessed from the deck name if left out
 *   --title <name>        rename the top-level deck (required for .txt / .csv)
 *   --private             upload as a public (catalog) deck instead of an official one that
 *                         everyone gets automatically
 *   --include-suspended   also import cards suspended in Anki
 *   --prune               delete cards from these decks that are no longer in the file
 *   --dry-run             parse and report, upload nothing
 *
 * Handles .apkg / .colpkg from any Anki version (collection.anki2, .anki21 and the
 * zstd-compressed .anki21b), renders every card from its note type's templates
 * (cloze included), uploads images and audio to the `flashcard-media` bucket and
 * keeps the note type's CSS. Re-importing an updated deck updates cards in place
 * (matched by Anki card id), so everyone's progress is kept.
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local, and
 * supabase/migrations/0006_flashcards.sql applied.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
import initSqlJs from 'sql.js';
import { mediaRefs, rewriteMedia } from '../mantis/src/features/flashcards/anki-render';
import { readApkg, sqlJsOpener, type ApkgModel, type SqlJsStatic } from '../mantis/src/features/flashcards/apkg';
import { parseAnkiText } from '../mantis/src/features/flashcards/text-import';
import { SUBJECTS } from '../lib/config/subjects';

config({ path: '.env.local' });

// ── CLI ─────────────────────────────────────────────────────────────────────

const argv = process.argv.slice(2);
const file = argv.find((a) => !a.startsWith('--') && !isFlagValue(a));
function isFlagValue(a: string) {
  const i = argv.indexOf(a);
  return i > 0 && ['--subject', '--title'].includes(argv[i - 1]);
}
const opt = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const flag = (name: string) => argv.includes(name);

const DRY = flag('--dry-run');
const OFFICIAL = !flag('--private');
const INCLUDE_SUSPENDED = flag('--include-suspended');
const PRUNE = flag('--prune');
const SUBJECT = opt('--subject');
const TITLE = opt('--title');
const BUCKET = 'flashcard-media';

if (!file) {
  console.error('Usage: npm run import:anki -- <deck.apkg | notes.txt> [--subject pharmacology] [--title "Name"] [--dry-run]');
  process.exit(1);
}
if (SUBJECT && !SUBJECTS.some((s) => s.code === SUBJECT)) {
  console.error(`Unknown subject "${SUBJECT}". Use one of: ${SUBJECTS.map((s) => s.code).join(', ')}`);
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!DRY && (!url || !key)) {
  console.error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local (or use --dry-run).');
  process.exit(1);
}
const db = DRY ? null : createClient(url!, key!, { auth: { persistSession: false } });

// ── Upload helpers ──────────────────────────────────────────────────────────

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

function storagePath(rootId: number, name: string) {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80);
  const h = createHash('sha1').update(name).digest('hex').slice(0, 8);
  return `anki/${rootId}/${h}-${safe}`;
}

function publicUrl(path: string) {
  return `${url}/storage/v1/object/public/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

async function inBatches<T>(items: T[], size: number, fn: (batch: T[], done: number) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await fn(items.slice(i, i + size), Math.min(items.length, i + size));
}

function guessSubject(name: string): string | null {
  const n = name.toLowerCase();
  const hit = SUBJECTS.find((s) => n.includes(s.name.toLowerCase()) || n.includes(s.code));
  return hit?.code ?? null;
}

// ── Main ────────────────────────────────────────────────────────────────────

interface OutCard {
  anki_card_id: number | null;
  anki_note_id: number | null;
  deckPath: string;
  modelId: number | null;
  front: string;
  back: string;
  front_html: string | null;
  back_html: string | null;
  tags: string[];
  position: number;
}

async function main() {
  const ext = extname(file!).toLowerCase();
  const bytes = readFileSync(file!);
  let cards: OutCard[] = [];
  let models = new Map<number, ApkgModel>();
  let media = new Map<string, Uint8Array>();
  const deckIds = new Map<string, number>(); // path → Anki deck id (synthetic for .txt)

  if (ext === '.txt' || ext === '.csv' || ext === '.tsv') {
    if (!TITLE) throw new Error('Text imports need --title "Deck name"');
    const parsed = parseAnkiText(bytes.toString('utf8'));
    // Synthetic, stable deck ids from the title so re-imports update the same deck.
    const synth = (p: string) => parseInt(createHash('sha1').update(`txt:${p}`).digest('hex').slice(0, 12), 16);
    cards = parsed.map((c, i) => {
      const path = c.deck ? `${TITLE}::${c.deck}` : TITLE;
      if (!deckIds.has(path)) deckIds.set(path, synth(path));
      return { anki_card_id: null, anki_note_id: null, deckPath: path, modelId: null, ...c, position: i };
    });
    if (!deckIds.has(TITLE)) deckIds.set(TITLE, synth(TITLE));
  } else {
    const SQL = (await initSqlJs()) as unknown as SqlJsStatic;
    const content = await readApkg(bytes, sqlJsOpener(SQL), { includeSuspended: INCLUDE_SUSPENDED, rootTitle: TITLE });
    models = new Map(content.models.map((m) => [m.id, m]));
    media = content.media;
    for (const d of content.decks) deckIds.set(d.path, d.ankiDeckId);
    cards = content.cards.map((c) => ({
      anki_card_id: c.ankiCardId,
      anki_note_id: c.ankiNoteId,
      deckPath: c.deckPath,
      modelId: c.modelId,
      front: c.front,
      back: c.back,
      front_html: c.frontHtml,
      back_html: c.backHtml,
      tags: c.tags,
      position: c.position,
    }));
    const skipped = content.skippedSuspended;
    if (skipped) console.log(`Skipped ${skipped} suspended cards (use --include-suspended to keep them).`);
  }

  // Media actually used by these cards.
  const used = new Set<string>();
  for (const c of cards) for (const h of [c.front_html ?? '', c.back_html ?? '']) for (const r of mediaRefs(h)) if (media.has(r)) used.add(r);

  const roots = [...new Set([...deckIds.keys()].map((p) => p.split('::')[0]))];
  console.log(`\n${basename(file!)}`);
  for (const p of [...deckIds.keys()].sort()) {
    const n = cards.filter((c) => c.deckPath === p).length;
    console.log(`  ${'  '.repeat(p.split('::').length - 1)}${p.split('::').pop()}  (${n} cards)`);
  }
  console.log(`  ${cards.length} cards · ${models.size} note types · ${used.size} media files`);
  if (DRY) return console.log('\nDry run: nothing uploaded.');
  if (!cards.length) return console.log('\nNo cards to import.');

  const rootAnkiId = deckIds.get(roots[0])!;

  // 1. Media
  const urlFor = new Map<string, string>();
  let uploaded = 0;
  await inBatches([...used], 8, async (batch) => {
    await Promise.all(
      batch.map(async (name) => {
        const path = storagePath(rootAnkiId, name);
        const put = () =>
          db!.storage
            .from(BUCKET)
            .upload(path, media.get(name)!, { upsert: true, contentType: MIME[extname(name).toLowerCase()] ?? 'application/octet-stream' });
        let { error } = await put();
        if (error) ({ error } = await put()); // one retry for a dropped connection
        if (error) throw new Error(`Media upload failed for ${name}: ${error.message}`);
        urlFor.set(name, publicUrl(path));
        if (++uploaded % 100 === 0) console.log(`  media ${uploaded}/${used.size}`);
      }),
    );
  });

  // 2. Note types (CSS)
  const noteTypeId = new Map<number, string>();
  for (const m of models.values()) {
    if (!cards.some((c) => c.modelId === m.id)) continue;
    const { data, error } = await db!
      .from('note_types')
      .upsert({ anki_model_id: m.id, name: m.name, kind: m.cloze ? 'cloze' : 'normal', css: m.css, updated_at: new Date().toISOString() }, { onConflict: 'anki_model_id' })
      .select('id')
      .single();
    if (error) throw new Error(`Note type ${m.name}: ${error.message}`);
    noteTypeId.set(m.id, data.id as string);
  }

  // 3. Decks, parents first
  const deckUuid = new Map<string, string>();
  // Parents first; siblings by name (GI01, GI02, … like Anki).
  const paths = [...deckIds.keys()].sort(
    (a, b) => a.split('::').length - b.split('::').length || a.localeCompare(b, undefined, { numeric: true }),
  );
  // Decks already uploaded keep their place, so updating one deck doesn't reorder the list.
  const { data: known, error: knownError } = await db!
    .from('decks')
    .select('anki_deck_id, position')
    .in('anki_deck_id', [...deckIds.values()]);
  if (knownError) throw new Error(`Decks: ${knownError.message}`);
  const placeOf = new Map((known ?? []).map((d) => [Number(d.anki_deck_id), d.position as number]));
  for (const [i, p] of paths.entries()) {
    const parts = p.split('::');
    const parent = parts.length > 1 ? deckUuid.get(parts.slice(0, -1).join('::')) : null;
    const subject = SUBJECT ?? guessSubject(p) ?? guessSubject(parts[0]);
    const { data, error } = await db!
      .from('decks')
      .upsert(
        {
          anki_deck_id: deckIds.get(p),
          parent_id: parent ?? null,
          title: parts[parts.length - 1],
          subject,
          is_official: OFFICIAL,
          is_public: true,
          position: placeOf.get(deckIds.get(p)!) ?? i,
          owner_user_id: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'anki_deck_id' },
      )
      .select('id')
      .single();
    if (error) throw new Error(`Deck ${p}: ${error.message}`);
    deckUuid.set(p, data.id as string);
  }

  // 4. Cards
  const fix = (h: string | null) => (h ? rewriteMedia(h, (n) => urlFor.get(n)) : h);
  const now = new Date().toISOString();
  const withIds = cards.filter((c) => c.anki_card_id != null);
  const withoutIds = cards.filter((c) => c.anki_card_id == null);
  const toRow = (c: OutCard) => ({
    deck_id: deckUuid.get(c.deckPath)!,
    note_type_id: c.modelId != null ? (noteTypeId.get(c.modelId) ?? null) : null,
    anki_card_id: c.anki_card_id,
    anki_note_id: c.anki_note_id,
    front: c.front || '(image)',
    back: c.back || '(image)',
    front_html: fix(c.front_html),
    back_html: fix(c.back_html),
    tags: c.tags,
    subject: SUBJECT ?? guessSubject(c.deckPath),
    position: c.position,
    updated_at: now,
  });
  await inBatches(withIds, 400, async (batch, done) => {
    const { error } = await db!.from('cards').upsert(batch.map(toRow), { onConflict: 'anki_card_id' });
    if (error) throw new Error(`Cards: ${error.message}`);
    console.log(`  cards ${done}/${cards.length}`);
  });
  if (withoutIds.length) {
    // Text imports have no stable card ids: replace the deck's cards.
    const ids = [...new Set(withoutIds.map((c) => deckUuid.get(c.deckPath)!))];
    await db!.from('cards').delete().in('deck_id', ids);
    await inBatches(withoutIds, 400, async (batch, done) => {
      const { error } = await db!.from('cards').insert(batch.map(toRow));
      if (error) throw new Error(`Cards: ${error.message}`);
      console.log(`  cards ${done}/${withoutIds.length}`);
    });
  }

  // 5. Optional prune
  if (PRUNE && withIds.length) {
    const keep = new Set(withIds.map((c) => c.anki_card_id));
    for (const id of new Set(deckUuid.values())) {
      const { data } = await db!.from('cards').select('id, anki_card_id').eq('deck_id', id);
      const gone = (data ?? []).filter((r) => r.anki_card_id != null && !keep.has(Number(r.anki_card_id))).map((r) => r.id as string);
      if (gone.length) {
        await db!.from('cards').delete().in('id', gone);
        console.log(`  pruned ${gone.length} cards`);
      }
    }
  }

  console.log(`\nDone. ${roots.join(', ')} ${OFFICIAL ? 'is now an official deck: everyone gets it' : 'is in the shared catalog'}.`);
}

main().catch((e) => {
  console.error(`\nImport failed: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
