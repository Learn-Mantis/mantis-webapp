import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { recordAnswer } from './api';

/**
 * Answers that couldn't reach Supabase (no signal) wait here and are sent on
 * the next refresh, so no review is lost. Each is tagged with who answered:
 * someone else signing in on this device must not receive them.
 */
type Answer = Parameters<typeof recordAnswer>[0];
type Pending = Omit<Answer, 'at'> & { at: string; uid?: string };
const KEY = 'mantis-answer-outbox-v1';

// One storage operation at a time: two failing answers must not overwrite each other.
let chain: Promise<unknown> = Promise.resolve();
function locked<R>(fn: () => Promise<R>): Promise<R> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

async function read(): Promise<Pending[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as Pending[];
  } catch {
    return [];
  }
}
const write = (list: Pending[]) => AsyncStorage.setItem(KEY, JSON.stringify(list));
const me = async () => (await supabase.auth.getSession()).data.session?.user.id;

export async function saveAnswer(input: Answer): Promise<'saved' | 'queued'> {
  try {
    await recordAnswer(input);
    return 'saved';
  } catch {
    const uid = await me();
    await locked(async () => write([...(await read()), { ...input, at: input.at.toISOString(), uid }]));
    return 'queued';
  }
}

export function flushOutbox(): Promise<number> {
  return locked(async () => {
    const list = await read();
    if (!list.length) return 0;
    const uid = await me();
    const left: Pending[] = [];
    let sent = 0;
    let offline = false;
    for (const p of list) {
      if (offline || (p.uid && p.uid !== uid)) {
        left.push(p);
        continue;
      }
      try {
        await recordAnswer({ ...p, at: new Date(p.at) });
        sent++;
      } catch (e) {
        // The card is gone: nothing to save it against.
        if (e instanceof Error && e.message.includes('card_not_found')) continue;
        left.push(p);
        offline = true; // keep the order; the rest would fail too
      }
    }
    await write(left);
    return sent;
  });
}
