import { clozeNumbers, renderCard, stripHtml } from './anki-render';

/**
 * Reads Anki's "Notes in Plain Text" export (.txt with #separator / #html /
 * #tags column headers), CSV / TSV, or pasted lines, and turns each note into
 * cards. Cloze notes ({{c1::…}}) make one card per cloze number, like Anki.
 */

export interface ImportedCard {
  front: string;
  back: string;
  front_html: string | null;
  back_html: string | null;
  tags: string[];
  deck: string | null;
}

interface Header {
  separator: string | null;
  html: boolean | null;
  tagsCol: number | null;
  deckCol: number | null;
  notetypeCol: number | null;
  guidCol: number | null;
}

const SEPARATORS: Record<string, string> = { tab: '\t', comma: ',', semicolon: ';', pipe: '|', space: ' ', colon: ':' };

function parseHeader(lines: string[]): { header: Header; body: string } {
  const header: Header = { separator: null, html: null, tagsCol: null, deckCol: null, notetypeCol: null, guidCol: null };
  let i = 0;
  for (; i < lines.length && lines[i].startsWith('#'); i++) {
    const m = /^#([a-z ]+):(.*)$/i.exec(lines[i].trim());
    if (!m) continue;
    const key = m[1].trim().toLowerCase();
    const val = m[2].trim();
    if (key === 'separator') header.separator = SEPARATORS[val.toLowerCase()] ?? val;
    else if (key === 'html') header.html = val.toLowerCase() === 'true';
    else if (key === 'tags column') header.tagsCol = Number(val) - 1;
    else if (key === 'deck column') header.deckCol = Number(val) - 1;
    else if (key === 'notetype column') header.notetypeCol = Number(val) - 1;
    else if (key === 'guid column') header.guidCol = Number(val) - 1;
  }
  return { header, body: lines.slice(i).join('\n') };
}

/** CSV with a configurable separator; quoted fields may contain separators, quotes ("") and newlines. */
function parseDelimited(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
      continue;
    }
    if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((f) => f.trim())) rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim())) rows.push(row);
  return rows;
}

function guessSeparator(body: string): string {
  const sample = body.split('\n').slice(0, 20).join('\n');
  if (sample.includes('\t')) return '\t';
  if (sample.includes(';')) return ';';
  return ',';
}

export function parseAnkiText(text: string): ImportedCard[] {
  const { header, body } = parseHeader(text.replace(/^\uFEFF/, '').split(/\r?\n/));
  const sep = header.separator ?? guessSeparator(body);
  const meta = new Set([header.tagsCol, header.deckCol, header.notetypeCol, header.guidCol].filter((n): n is number => n != null));
  const out: ImportedCard[] = [];

  for (const cols of parseDelimited(body, sep)) {
    const fields = cols.filter((_, i) => !meta.has(i)).map((f) => f.trim());
    if (fields.length < 1 || !fields[0]) continue;
    const tags = header.tagsCol != null ? (cols[header.tagsCol] ?? '').split(/\s+/).filter(Boolean) : [];
    const deck = header.deckCol != null ? (cols[header.deckCol] ?? '').trim() || null : null;
    const html = header.html ?? fields.some((f) => /<[a-z][^>]*>/i.test(f));

    const nums = clozeNumbers(fields[0]);
    if (nums.length) {
      // Cloze: Text + optional Extra.
      const qfmt = '{{cloze:Text}}';
      const afmt = '{{cloze:Text}}{{#Extra}}<br><br>{{Extra}}{{/Extra}}';
      const f = { Text: fields[0], Extra: fields.slice(1).join('<br>') };
      for (const n of nums) {
        const { question, answer } = renderCard(qfmt, afmt, f, { ord: n - 1, tags });
        out.push({ front: stripHtml(question), back: stripHtml(answer), front_html: question, back_html: answer, tags, deck });
      }
      continue;
    }

    if (fields.length < 2) continue;
    const [front, back, ...extra] = fields;
    if (html) {
      const q = front;
      const a = `${front}<hr id="answer">${back}${extra.filter(Boolean).map((x) => `<br><br>${x}`).join('')}`;
      out.push({ front: stripHtml(front), back: stripHtml([back, ...extra].join('\n')), front_html: q, back_html: a, tags, deck });
    } else {
      out.push({ front, back: [back, ...extra.filter(Boolean)].join('\n'), front_html: null, back_html: null, tags, deck });
    }
  }
  return out;
}
