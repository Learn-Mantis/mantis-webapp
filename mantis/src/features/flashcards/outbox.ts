import AsyncStorage from '@react-native-async-storage/async-storage';
import { recordAnswer } from './api';

/**
 * Answers that couldn't reach Supabase (no signal) wait here and are sent on
 * the next study session, so no review is ever lost.
 */

type Pending = Omit<Parameters<typeof recordAnswer>[0], 'at'> & { at: string };
const KEY = 'mantis-answer-outbox-v1';

async function read(): Promise<Pending[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as Pending[];
  } catch {
    return [];
  }
}

export async function saveAnswer(input: Parameters<typeof recordAnswer>[0]): Promise<'saved' | 'queued'> {
  try {
    await recordAnswer(input);
    return 'saved';
  } catch {
    const list = await read();
    list.push({ ...input, at: input.at.toISOString() });
    await AsyncStorage.setItem(KEY, JSON.stringify(list));
    return 'queued';
  }
}

export async function flushOutbox(): Promise<number> {
  const list = await read();
  if (!list.length) return 0;
  const left: Pending[] = [];
  for (const p of list) {
    try {
      await recordAnswer({ ...p, at: new Date(p.at) });
    } catch {
      left.push(p);
    }
  }
  await AsyncStorage.setItem(KEY, JSON.stringify(left));
  return list.length - left.length;
}
