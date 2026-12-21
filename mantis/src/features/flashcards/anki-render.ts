/**
 * Anki's card template language, enough to render real decks:
 *   {{Field}}  {{text:Field}}  {{cloze:Field}}  {{hint:Field}}  {{type:Field}}
 *   {{#Field}}…{{/Field}}  {{^Field}}…{{/Field}}  {{FrontSide}} {{Tags}} {{Deck}} {{Subdeck}} {{Card}} {{Type}}
 * Pure TypeScript with no dependencies: used by the app's importer and by the
 * `npm run import:anki` script.
 */

export interface RenderContext {
  /** 0-based template ord; for cloze note types, the cloze number − 1. */
  ord: number;
  side: 'question' | 'answer';
  /** Rendered question, substituted for {{FrontSide}} on the answer side. */
  frontSide?: string;
  tags?: string[];
  deck?: string;
  cardName?: string;
  noteType?: string;
}

const CLOZE_RE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;

export function stripHtml(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li)>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\[sound:[^\]]*\]/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

/** Cloze numbers used in a text, e.g. {1, 2} for "{{c1::a}} {{c2::b}}". */
export function clozeNumbers(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(CLOZE_RE)) out.add(Number(m[1]));
  return [...out].sort((a, b) => a - b);
}

export function renderCloze(text: string, n: number, side: 'question' | 'answer'): string {
  return text.replace(CLOZE_RE, (_all, num: string, content: string, hint?: string) => {
    if (Number(num) !== n) return content;
    if (side === 'question') return `<span class="cloze">[${hint ? hint : '...'}]</span>`;
    return `<span class="cloze">${content}</span>`;
  });
}

function isEmptyField(v: string | undefined) {
  return !v || !stripHtml(v).trim();
}

function fieldValue(name: string, fields: Record<string, string>, ctx: RenderContext): string {
  const parts = name.split(':').map((p) => p.trim());
  const key = parts.pop() ?? '';
  const filters = parts.reverse(); // Anki applies the innermost (rightmost) filter first

  let value: string;
  switch (key) {
    case 'FrontSide':
      value = ctx.frontSide ?? '';
      break;
    case 'Tags':
      value = (ctx.tags ?? []).join(' ');
      break;
    case 'Deck':
      value = ctx.deck ?? '';
      break;
    case 'Subdeck':
      value = (ctx.deck ?? '').split('::').pop() ?? '';
      break;
    case 'Card':
      value = ctx.cardName ?? '';
      break;
    case 'Type':
      value = ctx.noteType ?? '';
      break;
    default:
      value = fields[key] ?? '';
  }

  for (const f of filters) {
    if (f === 'text') value = stripHtml(value);
    else if (f === 'cloze') value = renderCloze(value, ctx.ord + 1, ctx.side);
    else if (f === 'cloze-only') value = '';
    else if (f === 'hint') value = isEmptyField(value) ? '' : `<details class="hint"><summary>Show hint</summary>${value}</details>`;
    else if (f === 'type') value = ''; // typing answers isn't supported on phones
    else if (f.startsWith('tts')) value = '';
    // furigana / kana / kanji and unknown filters: keep the value as is
  }
  return value;
}

function findClose(tmpl: string, name: string, from: number): number {
  // Matching {{/name}}, allowing nested sections with the same name.
  const open = new RegExp(`\\{\\{[#^]\\s*${escapeRe(name)}\\s*\\}\\}`, 'g');
  const close = new RegExp(`\\{\\{/\\s*${escapeRe(name)}\\s*\\}\\}`, 'g');
  let depth = 1;
  let pos = from;
  for (;;) {
    open.lastIndex = pos;
    close.lastIndex = pos;
    const o = open.exec(tmpl);
    const c = close.exec(tmpl);
    if (!c) return -1;
    if (o && o.index < c.index) {
      depth++;
      pos = o.index + o[0].length;
    } else {
      depth--;
      if (depth === 0) return c.index;
      pos = c.index + c[0].length;
    }
  }
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function renderTemplate(tmpl: string, fields: Record<string, string>, ctx: RenderContext): string {
  let out = '';
  let i = 0;
  const section = /\{\{([#^])\s*([^}]+?)\s*\}\}/g;
  for (;;) {
    section.lastIndex = i;
    const m = section.exec(tmpl);
    if (!m) break;
    out += substitute(tmpl.slice(i, m.index), fields, ctx);
    const name = m[2];
    const bodyStart = m.index + m[0].length;
    const end = findClose(tmpl, name, bodyStart);
    if (end < 0) {
      i = bodyStart; // unbalanced: drop the opener
      continue;
    }
    const body = tmpl.slice(bodyStart, end);
    const key = name.split(':').pop()!.trim();
    const v = key === 'FrontSide' ? ctx.frontSide : key === 'Tags' ? (ctx.tags ?? []).join(' ') : fields[key];
    const show = m[1] === '#' ? !isEmptyField(v) : isEmptyField(v);
    if (show) out += renderTemplate(body, fields, ctx);
    i = end + tmpl.slice(end).indexOf('}}') + 2;
  }
  return out + substitute(tmpl.slice(i), fields, ctx);
}

function substitute(s: string, fields: Record<string, string>, ctx: RenderContext) {
  return s.replace(/\{\{([^#^/][^}]*?)\}\}/g, (_all, name: string) => fieldValue(name.trim(), fields, ctx));
}

/** Renders one card's question and answer from its note type templates. */
export function renderCard(
  qfmt: string,
  afmt: string,
  fields: Record<string, string>,
  ctx: Omit<RenderContext, 'side' | 'frontSide'>,
): { question: string; answer: string } {
  const question = renderTemplate(qfmt, fields, { ...ctx, side: 'question' });
  const answer = renderTemplate(afmt, fields, { ...ctx, side: 'answer', frontSide: question });
  return { question, answer };
}

/** Media files a card's HTML refers to (images and [sound:…]). */
export function mediaRefs(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/\bsrc\s*=\s*["']?([^"'\s>]+)["']?/gi)) {
    if (!/^(https?:|data:|\/\/)/i.test(m[1])) out.add(decodeURIComponent(m[1]));
  }
  for (const m of html.matchAll(/\[sound:([^\]]+)\]/g)) out.add(m[1]);
  return [...out];
}

/** Points media references at uploaded URLs; [sound:x] becomes an audio player. */
export function rewriteMedia(html: string, urlFor: (name: string) => string | undefined): string {
  return html
    .replace(/\bsrc\s*=\s*(["']?)([^"'\s>]+)\1/gi, (all, q: string, name: string) => {
      if (/^(https?:|data:|\/\/)/i.test(name)) return all;
      const url = urlFor(decodeURIComponent(name));
      return url ? `src="${url}"` : all;
    })
    .replace(/\[sound:([^\]]+)\]/g, (_all, name: string) => {
      const url = urlFor(name);
      return url ? `<audio controls preload="none" src="${url}"></audio>` : '';
    });
}
