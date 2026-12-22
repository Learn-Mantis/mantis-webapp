import { Directory, File, Paths } from 'expo-file-system';

/** Phone: downloaded decks live in the app's own folder. The web version is offline-files.web.ts. */
const root = new Directory(Paths.document, 'offline');
const media = new Directory(root, 'media');
const ensure = () => media.create({ intermediates: true, idempotent: true });
const jsonFile = (key: string) => new File(root, `${key}.json`);
/** Uploaded file names are unique and never reused, so the path is a safe name. */
const mediaFile = (url: string) => new File(media, url.split('/flashcard-media/')[1].replace(/[^\w.-]+/g, '_'));

export const MEDIA_URL = /https?:\/\/[^"'()\s<>\\]+\/storage\/v1\/object\/public\/flashcard-media\/[^"'()\s<>\\]+/g;

export async function readJson<V>(key: string): Promise<V | null> {
  try {
    const f = jsonFile(key);
    return f.exists ? (JSON.parse(await f.text()) as V) : null;
  } catch {
    return null;
  }
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  ensure();
  await jsonFile(key).write(JSON.stringify(value));
}

export async function removeJson(key: string): Promise<void> {
  const f = jsonFile(key);
  if (f.exists) f.delete();
}

/** Keeps one image or sound on the device. Returns its size. */
export async function saveMedia(url: string): Promise<number> {
  ensure();
  const dest = mediaFile(url);
  if (dest.exists && dest.size > 0) return dest.size;
  // Downloaded under another name first: a cut-off download must not look complete.
  const part = new File(media, `${dest.name}.part`);
  if (part.exists) part.delete();
  await File.downloadFileAsync(url, part);
  await part.move(dest);
  return mediaFile(url).size;
}

export async function removeMedia(urls: string[]): Promise<void> {
  for (const url of urls) {
    const f = mediaFile(url);
    if (f.exists) f.delete();
  }
}

const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4' };

/** Swaps links to downloaded images for the images themselves, so cards show them offline. */
export function withLocalMedia(html: string): string {
  return html.replace(MEDIA_URL, (url) => {
    try {
      const f = mediaFile(url);
      const type = TYPES[url.split('.').pop()!.toLowerCase()];
      return type && f.exists && f.size > 0 ? `data:${type};base64,${f.base64Sync()}` : url;
    } catch {
      return url;
    }
  });
}
