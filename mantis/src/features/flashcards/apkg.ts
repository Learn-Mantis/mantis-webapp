import { decompress } from 'fzstd';
import JSZip from 'jszip';
import { mediaRefs, renderCard, stripHtml } from './anki-render';

/**
 * Reads an Anki .apkg / .colpkg (any Anki version: collection.anki2, .anki21 and
 * the zstd-compressed .anki21b with protobuf note types) and renders every card
 * from its note type's templates. Shared by the app's importer and by
 * `npm run import:anki`, so both produce identical cards.
 *
 * SQLite is passed in by the caller: sql.js in Node and on the web, Expo's
 * native SQLite on Android / iOS (Hermes can't compile sql.js).
 */

export interface SqlDb {
  /** Rows as objects; blob columns as Uint8Array. */
  all(sql: string): Record<string, unknown>[];
  close(): void;
}
export type OpenDb = (bytes: Uint8Array) => Promise<SqlDb>;

/** Adapter for sql.js (Node / web). */
export interface SqlJsStatic {
  Database: new (data?: Uint8Array) => {
    exec(sql: string): { columns: string[]; values: unknown[][] }[];
    close(): void;
  };
}
export function sqlJsOpener(SQL: SqlJsStatic): OpenDb {
  return async (bytes) => {
    const db = new SQL.Database(bytes);
    return {
      all(sql) {
        const res = db.exec(sql);
        if (!res.length) return [];
        const { columns, values } = res[0];
        return values.map((v) => Object.fromEntries(columns.map((c, i) => [c, v[i]])));
      },
      close: () => db.close(),
    };
  };
}

export interface ApkgModel {
  id: number;
  name: string;
  cloze: boolean;
  css: string;
  fields: string[];
  templates: { ord: number; name: string; qfmt: string; afmt: string }[];
}

export interface ApkgCard {
  ankiCardId: number;
  ankiNoteId: number;
  deckPath: string;
  ankiDeckId: number;
  modelId: number;
  front: string;
  back: string;
  frontHtml: string;
  backHtml: string;
  tags: string[];
  position: number;
}

export interface ApkgDeck {
  path: string;
  ankiDeckId: number;
}

export interface ApkgContent {
  decks: ApkgDeck[];
  cards: ApkgCard[];
  models: ApkgModel[];
  /** Real filename → bytes, only for media the cards use. */
  media: Map<string, Uint8Array>;
  skippedSuspended: number;
}

// ── helpers ─────────────────────────────────────────────────────────────────

/** UTF-8 decode that works without TextDecoder (older Hermes). */
export function utf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i++];
    let cp: number;
    if (b < 0x80) cp = b;
    else if (b < 0xe0) cp = ((b & 0x1f) << 6) | (bytes[i++] & 0x3f);
    else if (b < 0xf0) cp = ((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    else cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    out += String.fromCodePoint(cp);
  }
  return out;
}

type PbValue = number | Uint8Array;
/** Minimal protobuf reader: field number → values (varints and length-delimited). */
export function readPb(buf: Uint8Array): Map<number, PbValue[]> {
  const out = new Map<number, PbValue[]>();
  let i = 0;
  const varint = () => {
    let shift = 0;
    let result = 0;
    for (;;) {
      const b = buf[i++];
      result += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return result;
      shift += 7;
    }
  };
  while (i < buf.length) {
    const tag = varint();
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    let v: PbValue;
    if (wire === 0) v = varint();
    else if (wire === 2) {
      const len = varint();
      v = buf.subarray(i, i + len);
      i += len;
    } else if (wire === 1) {
      i += 8;
      continue;
    } else if (wire === 5) {
      i += 4;
      continue;
    } else break;
    out.set(field, [...(out.get(field) ?? []), v]);
  }
  return out;
}
export const pbString = (m: Map<number, PbValue[]>, f: number) => {
  const v = m.get(f)?.[0];
  return v instanceof Uint8Array ? utf8(v) : '';
};
export const pbNumber = (m: Map<number, PbValue[]>, f: number) => {
  const v = m.get(f)?.[0];
  return typeof v === 'number' ? v : 0;
};

const isZstd = (b: Uint8Array) => b.length > 4 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd;
export const unzstd = (b: Uint8Array) => (isZstd(b) ? decompress(b) : b);

const rows = (d: SqlDb, sql: string) => d.all(sql);

const hasTable = (d: SqlDb, name: string) => rows(d, `select name from sqlite_master where type='table' and name='${name}'`).length > 0;

function readModels(d: SqlDb): Map<number, ApkgModel> {
  const out = new Map<number, ApkgModel>();
  if (hasTable(d, 'notetypes')) {
    for (const nt of rows(d, 'select id, name, config from notetypes')) {
      const cfg = readPb(nt.config as Uint8Array);
      out.set(Number(nt.id), {
        id: Number(nt.id),
        name: String(nt.name),
        cloze: pbNumber(cfg, 1) === 1,
        css: pbString(cfg, 3),
        fields: rows(d, `select name from fields where ntid=${nt.id} order by ord`).map((f) => String(f.name)),
        templates: rows(d, `select ord, name, config from templates where ntid=${nt.id} order by ord`).map((t) => {
          const tc = readPb(t.config as Uint8Array);
          return { ord: Number(t.ord), name: String(t.name), qfmt: pbString(tc, 1), afmt: pbString(tc, 2) };
        }),
      });
    }
    return out;
  }
  const col = rows(d, 'select models from col')[0];
  const models = JSON.parse(String(col.models)) as Record<
    string,
    {
      id: number;
      name: string;
      type: number;
      css: string;
      flds: { name: string; ord: number }[];
      tmpls: { name: string; ord: number; qfmt: string; afmt: string }[];
    }
  >;
  for (const m of Object.values(models)) {
    out.set(Number(m.id), {
      id: Number(m.id),
      name: m.name,
      cloze: m.type === 1,
      css: m.css,
      fields: [...m.flds].sort((a, b) => a.ord - b.ord).map((f) => f.name),
      templates: m.tmpls.map((t) => ({ ord: t.ord, name: t.name, qfmt: t.qfmt, afmt: t.afmt })),
    });
  }
  return out;
}

function readDecks(d: SqlDb): Map<number, string> {
  const out = new Map<number, string>();
  if (hasTable(d, 'decks') && rows(d, "select * from pragma_table_info('decks') where name='kind'").length) {
    for (const r of rows(d, 'select id, name from decks')) out.set(Number(r.id), String(r.name).split('\x1f').join('::'));
    return out;
  }
  const col = rows(d, 'select decks from col')[0];
  for (const dk of Object.values(JSON.parse(String(col.decks)) as Record<string, { id: number; name: string }>)) out.set(Number(dk.id), dk.name);
  return out;
}

async function readMediaNames(zip: JSZip): Promise<Map<string, string>> {
  // Real filename → zip entry name.
  const out = new Map<string, string>();
  const mediaFile = zip.file('media');
  if (!mediaFile) return out;
  const raw = await mediaFile.async('uint8array');
  const asText = utf8(raw).trim();
  if (asText.startsWith('{')) {
    for (const [entry, name] of Object.entries(JSON.parse(asText) as Record<string, string>)) out.set(name, entry);
    return out;
  }
  const entries = readPb(unzstd(raw)).get(1) ?? [];
  entries.forEach((e, i) => {
    const m = readPb(e as Uint8Array);
    const legacy = m.get(255)?.[0];
    out.set(pbString(m, 1), String(typeof legacy === 'number' ? legacy : i));
  });
  return out;
}

// ── main ────────────────────────────────────────────────────────────────────

export async function readApkg(
  bytes: Uint8Array | ArrayBuffer,
  openDb: OpenDb,
  opts: { includeSuspended?: boolean; rootTitle?: string } = {},
): Promise<ApkgContent> {
  const zip = await JSZip.loadAsync(bytes);
  const colFile = zip.file('collection.anki21b') ?? zip.file('collection.anki21') ?? zip.file('collection.anki2');
  if (!colFile) throw new Error('No Anki collection in this file. Is it an .apkg?');
  const d = await openDb(unzstd(await colFile.async('uint8array')));
  try {
    const models = readModels(d);
    const deckNames = readDecks(d);
    const rename = (path: string) => (opts.rootTitle ? [opts.rootTitle, ...path.split('::').slice(1)].join('::') : path);

    const notes = new Map<number, { mid: number; tags: string[]; fields: string[] }>();
    for (const n of rows(d, 'select id, mid, tags, flds from notes')) {
      notes.set(Number(n.id), {
        mid: Number(n.mid),
        tags: String(n.tags).trim().split(/\s+/).filter(Boolean),
        fields: String(n.flds).split('\x1f'),
      });
    }

    const cards: ApkgCard[] = [];
    const deckIds = new Map<string, number>();
    const pathToId = new Map<string, number>();
    for (const [id, name] of deckNames) pathToId.set(rename(name), id);
    let skippedSuspended = 0;
    let position = 0;

    const ankiCards = rows(d, 'select id, nid, did, ord, queue from cards order by did, case when type = 0 then due else 0 end, nid, ord');
    for (const r of ankiCards) {
      if (Number(r.queue) === -1 && !opts.includeSuspended) {
        skippedSuspended++;
        continue;
      }
      const note = notes.get(Number(r.nid));
      const model = note && models.get(note.mid);
      if (!note || !model) continue;
      const fields = Object.fromEntries(model.fields.map((name, i) => [name, note.fields[i] ?? '']));
      const ord = Number(r.ord);
      const tmpl = model.cloze ? model.templates[0] : model.templates.find((t) => t.ord === ord);
      if (!tmpl) continue;
      const deckPath = rename(deckNames.get(Number(r.did)) ?? 'Default');
      const { question, answer } = renderCard(tmpl.qfmt, tmpl.afmt, fields, {
        ord,
        tags: note.tags,
        deck: deckPath,
        cardName: tmpl.name,
        noteType: model.name,
      });
      if (!stripHtml(question) && !/<img|\[sound:/i.test(question)) continue; // empty card
      const parts = deckPath.split('::');
      for (let i = 1; i <= parts.length; i++) {
        const p = parts.slice(0, i).join('::');
        if (!deckIds.has(p)) deckIds.set(p, pathToId.get(p) ?? hashId(`deck:${p}`));
      }
      cards.push({
        ankiCardId: Number(r.id),
        ankiNoteId: Number(r.nid),
        deckPath,
        ankiDeckId: deckIds.get(deckPath)!,
        modelId: model.id,
        front: stripHtml(question),
        back: stripHtml(answer.replace(question, '')),
        frontHtml: question,
        backHtml: answer,
        tags: note.tags,
        position: position++,
      });
    }

    // Media the cards actually use.
    const names = await readMediaNames(zip);
    const media = new Map<string, Uint8Array>();
    for (const c of cards) {
      for (const ref of [...mediaRefs(c.frontHtml), ...mediaRefs(c.backHtml)]) {
        if (media.has(ref)) continue;
        const entry = names.get(ref);
        const f = entry != null ? zip.file(entry) : null;
        if (f) media.set(ref, unzstd(await f.async('uint8array')));
      }
    }

    const usedModels = new Set(cards.map((c) => c.modelId));
    return {
      decks: [...deckIds].map(([path, ankiDeckId]) => ({ path, ankiDeckId })).sort((a, b) => a.path.split('::').length - b.path.split('::').length),
      cards,
      models: [...models.values()].filter((m) => usedModels.has(m.id)),
      media,
      skippedSuspended,
    };
  } finally {
    d.close();
  }
}

/** Stable positive id from a string (for decks with no Anki id). */
export function hashId(s: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export const MEDIA_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

export function mimeFor(name: string) {
  return MEDIA_MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
}

/** Storage-safe object name for a media file. */
export function safeMediaName(name: string) {
  return `${hashId(name).toString(36)}-${name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80)}`;
}
