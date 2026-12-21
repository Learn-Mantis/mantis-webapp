/**
 * Uploads the Mantis decks written in features/flashcards/official-decks.ts to
 * Supabase as official decks, so every app user gets them automatically.
 *
 *   npm run seed:decks            # upload / update
 *   npm run seed:decks -- --dry-run
 *
 * Safe to re-run: decks and cards get fixed ids (derived from their ids in the
 * file), so edits update cards in place and everyone's progress is kept.
 * The placeholder CATALOG_DECKS (template cards only) are not uploaded.
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.
 */
import { createClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
import { OFFICIAL_DECKS } from '../features/flashcards/official-decks';
import { SUBJECTS } from '../lib/config/subjects';
import { hashId } from '../mantis/src/features/flashcards/apkg';

config({ path: '.env.local' });
const DRY = process.argv.includes('--dry-run');

/** "Pharmacology" → pharmacology; anything unknown (General Medicine, Cardiology…) → medicine. */
function subjectCode(name?: string): string {
  const n = (name ?? '').toLowerCase();
  return SUBJECTS.find((s) => n.includes(s.name.toLowerCase()) || n.includes(s.code))?.code ?? 'medicine';
}

async function main() {
  console.log(`${OFFICIAL_DECKS.length} decks, ${OFFICIAL_DECKS.reduce((a, d) => a + d.cards.length, 0)} cards`);
  for (const { deck, cards } of OFFICIAL_DECKS) console.log(`  ${deck.title}  (${cards.length} cards, ${subjectCode(deck.subject)})`);
  if (DRY) return console.log('\nDry run: nothing uploaded.');

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local');
  const db = createClient(url, key, { auth: { persistSession: false } });

  for (const [i, { deck, cards }] of OFFICIAL_DECKS.entries()) {
    const { data, error } = await db
      .from('decks')
      .upsert(
        {
          anki_deck_id: hashId(`mantis:${deck.id}`),
          title: deck.title,
          description: deck.description ?? null,
          subject: subjectCode(deck.subject),
          is_official: true,
          is_public: true,
          owner_user_id: null,
          parent_id: null,
          position: i,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'anki_deck_id' },
      )
      .select('id')
      .single();
    if (error) throw new Error(`${deck.title}: ${error.message}`);

    const rows = cards.map((c, j) => ({
      deck_id: data.id as string,
      anki_card_id: hashId(`mantis:${c.id}`),
      front: c.front,
      back: c.back,
      explanation: c.explanation ?? null,
      clinical_pearl: c.clinicalPearl ?? null,
      mnemonic: c.mnemonic ?? null,
      subject: subjectCode(c.subject ?? deck.subject),
      tags: c.tags ?? [],
      position: c.position ?? j,
      updated_at: new Date().toISOString(),
    }));
    const { error: e2 } = await db.from('cards').upsert(rows, { onConflict: 'anki_card_id' });
    if (e2) throw new Error(`${deck.title} cards: ${e2.message}`);
    console.log(`✓ ${deck.title}`);
  }
  console.log('\nDone. Everyone gets these decks the next time they open the app.');
}

main().catch((e) => {
  console.error(`\nUpload failed: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
