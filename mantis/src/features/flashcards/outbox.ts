import AsyncStorage from '@react-native-async-storage/async-storage';
import { storedUserId } from '@/lib/supabase';
import { recordAnswer } from './api';
import { applyAnswer } from './offline';

/**
 * Every answer is written here first, then sent to Supabase in order. Without a
 * signal it waits and goes out on a later refresh, so no review is lost. Each is
 * tagged with who answered: someone else signing in on this device must not
 * receive them.
 */
type Answer = Parameters<typeof recordAnswer>[0];
type Pending = Omit<Answer, 'at'> & { at: string; uid?: string };
const KEY = 'mantis-answer-outbox-v1';
const same = (a: Pending, b: Pending) => a.cardId === b.cardId && a.at === b.at;

/** Runs one task at a time. */
function queue() {
  let chain: Promise<unknown> = Promise.resolve();
  return <R>(fn: () => Promise<R>): Promise<R> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
  };
}
const storing = queue();
const sending = queue();

async function read(): Promise<Pending[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as Pending[];
  } catch {
    return [];
  }
}
const write = (list: Pending[]) => AsyncStorage.setItem(KEY, JSON.stringify(list));
const drop = (p: Pending) => storing(async () => write((await read()).filter((x) => !same(x, p))));

/** This person's answers that haven't reached the server yet. */
export async function unsentAnswers(): Promise<Pending[]> {
  const uid = await storedUserId();
  return (await storing(read)).filter((p) => !p.uid || p.uid === uid);
}

export async function saveAnswer({ deckId, ...input }: Answer & { deckId: string }): Promise<'saved' | 'queued'> {
  const p: Pending = { ...input, at: input.at.toISOString(), uid: await storedUserId() };
  await Promise.all([storing(async () => write([...(await read()), p])), applyAnswer(deckId, input.cardId, input.next).catch(() => {})]);
  await flushOutbox();
  return (await storing(read)).some((x) => same(x, p)) ? 'queued' : 'saved';
}

export function flushOutbox(): Promise<number> {
  return sending(async () => {
    const uid = await storedUserId();
    let sent = 0;
    for (const p of await storing(read)) {
      if (p.uid && p.uid !== uid) continue;
      try {
        await recordAnswer({ ...p, at: new Date(p.at) });
        await drop(p);
        sent++;
      } catch (e) {
        const message = e instanceof Error ? e.message : '';
        // The card is gone: nothing to save it against.
        if (message.includes('card_not_found')) await drop(p);
        // No signal: the rest would fail too. Anything else is about this answer only.
        else if (/fetch|network|timed? ?out|abort|load failed|connection/i.test(message)) break;
      }
    }
    return sent;
  });
}
