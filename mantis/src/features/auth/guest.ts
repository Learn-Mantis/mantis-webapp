import AsyncStorage from '@react-native-async-storage/async-storage'
import { battleApi, BattleApiError, type BattleProfile } from '@/features/battle/api'
import { supabase, supabaseConfigured } from '@/lib/supabase'

/**
 * Guests study and battle under a Supabase anonymous session. The server hands
 * back a merge secret (a new one on every ensure_battle_profile call, which
 * replaces the last); after sign-up / log-in it moves the guest's flashcard
 * progress, battles and rating into the account.
 */
const MERGE_SECRET_KEY = 'mantis_guest_merge'

let inFlight: Promise<BattleProfile> | null = null

/** Makes sure there is a session (account or guest) with a battle profile. */
export function ensurePlayer(): Promise<BattleProfile> {
  // Screens often ask at the same moment: share one call so only one merge
  // secret is issued and the stored one is always the latest.
  inFlight ??= createPlayer().finally(() => {
    inFlight = null
  })
  return inFlight
}

async function createPlayer(): Promise<BattleProfile> {
  if (!supabaseConfigured) throw new BattleApiError('not_configured')
  const { data, error: unreadable } = await supabase.auth.getSession()
  // Couldn't refresh the login (offline, server busy): that is not "signed out",
  // and a guest session here would replace the person's account.
  if (unreadable) throw unreadable
  if (!data.session) {
    const { error } = await supabase.auth.signInAnonymously()
    if (error) throw new BattleApiError('guest_disabled')
  }
  const profile = await battleApi.ensureProfile()
  if (profile.is_guest && profile.merge_secret) await AsyncStorage.setItem(MERGE_SECRET_KEY, profile.merge_secret)
  return profile
}

/** Redeems a stored guest secret for the signed-in account. Safe to call often. */
export async function mergeStoredGuest(): Promise<{ merged: boolean; ratingAdopted: boolean }> {
  const none = { merged: false, ratingAdopted: false }
  const secret = await AsyncStorage.getItem(MERGE_SECRET_KEY)
  if (!secret) return none
  // Flashcards first: merge_guest consumes the secret. If this fails, stop and
  // keep the secret so a later launch can try again.
  const fc = await supabase.rpc('fc_merge_guest', { p_secret: secret })
  if (fc.error) return none
  try {
    const res = await battleApi.mergeGuest(secret)
    await AsyncStorage.removeItem(MERGE_SECRET_KEY)
    const cards = Boolean((fc.data as { merged?: boolean } | null)?.merged)
    return { merged: res.merged || cards, ratingAdopted: Boolean(res.rating_adopted) }
  } catch {
    return none
  }
}
