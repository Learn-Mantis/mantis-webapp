import { supabase } from '@/lib/supabase';

/** What people call a card's type; Anki note types are matched to one of these. */
export type CardType = 'basic' | 'reversed' | 'cloze' | 'image';
export const CARD_TYPES: { id: CardType; label: string }[] = [
  { id: 'image', label: 'Image occlusion' },
  { id: 'cloze', label: 'Cloze' },
  { id: 'basic', label: 'Basic' },
  { id: 'reversed', label: 'Reversed' },
];
export const isCardType = (v: unknown): v is CardType => CARD_TYPES.some((t) => t.id === v);
export const cardTypeLabel = (id: CardType) => CARD_TYPES.find((t) => t.id === id)!.label;

export function typeOf(note: { name: string; kind: string }): CardType {
  if (/occlusion/i.test(note.name)) return 'image';
  if (note.kind === 'cloze') return 'cloze';
  return /revers/i.test(note.name) ? 'reversed' : 'basic';
}

/** PostgREST filter for one type. Cards made in the app have no note type: basic. */
export async function typeFilter(type: CardType): Promise<string> {
  const { data, error } = await supabase.from('note_types').select('id, name, kind');
  if (error) throw new Error(error.message);
  const ids = (data as { id: string; name: string; kind: string }[]).filter((n) => typeOf(n) === type).map((n) => n.id);
  const parts = [ids.length ? `note_type_id.in.(${ids.join(',')})` : '', type === 'basic' ? 'note_type_id.is.null' : ''].filter(Boolean);
  // No such note type: match nothing.
  return parts.join(',') || 'id.is.null';
}
