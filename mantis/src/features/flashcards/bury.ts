import AsyncStorage from '@react-native-async-storage/async-storage';

/** Cards hidden until the next study day (Anki "Bury"), kept on this device. */
const KEY = 'mantis-buried-v1';

export async function buriedCards(now = Date.now()): Promise<Set<string>> {
  try {
    const all = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Record<string, number>;
    return new Set(Object.keys(all).filter((id) => all[id] > now));
  } catch {
    return new Set();
  }
}

export async function buryCard(cardId: string, until: Date) {
  const now = Date.now();
  let all: Record<string, number> = {};
  try {
    all = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Record<string, number>;
  } catch {
    // corrupted: start over
  }
  const next = Object.fromEntries(Object.entries(all).filter(([, t]) => t > now));
  next[cardId] = until.getTime();
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
}
