import { supabase } from '@/lib/supabase';
import { rewriteMedia } from './anki-render';
import { mimeFor, readApkg, safeMediaName, type ApkgContent } from './apkg';
import { sqliteOpener } from './sqlite-opener';

/**
 * In-app .apkg import: parses the file on the device, uploads its images /
 * audio to your folder in Storage, and creates the decks (nested like in Anki),
 * note-type styling and cards as decks you own. Optionally shared with everyone.
 */

export async function parseApkg(bytes: Uint8Array, rootTitle?: string): Promise<ApkgContent> {
  return readApkg(bytes, await sqliteOpener(), { rootTitle });
}

export interface ImportProgress {
  stage: 'media' | 'decks' | 'cards' | 'done';
  done: number;
  total: number;
}

export async function importApkg(
  content: ApkgContent,
  opts: { subject: string | null; folderId: string | null; share: boolean; rootTitle?: string },
  onProgress: (p: ImportProgress) => void,
): Promise<string> {
  const { data: session } = await supabase.auth.getSession();
  const uid = session.session?.user.id;
  if (!uid) throw new Error('not_signed_in');
  const batch = Date.now().toString(36);

  // 1. Media
  const urls = new Map<string, string>();
  let i = 0;
  for (const [name, bytes] of content.media) {
    const path = `user/${uid}/${batch}/${safeMediaName(name)}`;
    const { error } = await supabase.storage.from('flashcard-media').upload(path, bytes, { contentType: mimeFor(name), upsert: true });
    if (error) throw new Error(`Couldn’t upload ${name}: ${error.message}`);
    urls.set(name, supabase.storage.from('flashcard-media').getPublicUrl(path).data.publicUrl);
    onProgress({ stage: 'media', done: ++i, total: content.media.size });
  }

  // 2. Note types (the deck's CSS)
  const noteTypeId = new Map<number, string>();
  for (const m of content.models) {
    const { data, error } = await supabase
      .from('note_types')
      .insert({ owner_user_id: uid, name: m.name, kind: m.cloze ? 'cloze' : 'normal', css: m.css })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    noteTypeId.set(m.id, data.id as string);
  }

  // 3. Decks, parents first
  const deckId = new Map<string, string>();
  let rootId = '';
  for (const [n, d] of content.decks.entries()) {
    const parts = d.path.split('::');
    const parent = parts.length > 1 ? deckId.get(parts.slice(0, -1).join('::')) : opts.folderId;
    const { data, error } = await supabase
      .from('decks')
      .insert({
        owner_user_id: uid,
        parent_id: parent ?? null,
        title: parts.length === 1 && opts.rootTitle?.trim() ? opts.rootTitle.trim() : parts[parts.length - 1],
        subject: opts.subject,
        is_public: opts.share && parts.length === 1,
        position: n,
      })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    deckId.set(d.path, data.id as string);
    if (!rootId) rootId = data.id as string;
    onProgress({ stage: 'decks', done: n + 1, total: content.decks.length });
  }

  // 4. Cards
  const fix = (h: string) => rewriteMedia(h, (name) => urls.get(name));
  for (let k = 0; k < content.cards.length; k += 300) {
    const { error } = await supabase.from('cards').insert(
      content.cards.slice(k, k + 300).map((c) => ({
        deck_id: deckId.get(c.deckPath)!,
        note_type_id: noteTypeId.get(c.modelId) ?? null,
        anki_note_id: c.ankiNoteId,
        front: c.front || '(image)',
        back: c.back || '(image)',
        front_html: fix(c.frontHtml),
        back_html: fix(c.backHtml),
        tags: c.tags,
        subject: opts.subject,
        position: c.position,
      })),
    );
    if (error) throw new Error(error.message);
    onProgress({ stage: 'cards', done: Math.min(content.cards.length, k + 300), total: content.cards.length });
  }

  onProgress({ stage: 'done', done: 1, total: 1 });
  return rootId;
}
