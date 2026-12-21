import { deserializeDatabaseAsync } from 'expo-sqlite';
import type { OpenDb } from './apkg';

/** Android / iOS: Expo's native SQLite opens the Anki collection from memory. */
export async function sqliteOpener(): Promise<OpenDb> {
  return async (bytes) => {
    const db = await deserializeDatabaseAsync(bytes);
    return {
      all: (sql) => db.getAllSync<Record<string, unknown>>(sql),
      close: () => db.closeSync(),
    };
  };
}
