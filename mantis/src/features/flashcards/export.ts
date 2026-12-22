import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Phone: hands the file to the share sheet (save to Files, send to Anki…). */
export async function saveTextFile(name: string, text: string) {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/plain', dialogTitle: name });
}
