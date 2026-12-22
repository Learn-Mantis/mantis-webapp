import { useCallback, useState } from 'react'
import { useRouter, type Href } from 'expo-router'
import { useToast } from '@/components/ui/toast'
import { ensurePlayer } from '@/features/auth/guest'
import { battleApi, BattleApiError } from './api'
import type { BattleModeKey } from '@/lib/config/battle-modes'

export function playPath(battleId: string): Href {
  return `/battle/play/${battleId}` as Href
}

/**
 * Creates bot / challenge battles (starting a guest session first if needed)
 * and opens them. Live battles come from matchmaking instead.
 */
export function useStartBattle() {
  const router = useRouter()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  const run = useCallback(
    async (create: () => Promise<string>) => {
      setBusy(true)
      try {
        await ensurePlayer()
        const id = await create()
        // Replace the setup (or old results) screen: Back from a battle goes to the hub.
        router.replace(playPath(id))
        return id
      } catch (e) {
        toast(e instanceof BattleApiError ? e.message : 'Could not start the battle. Please try again.', 'error')
        return null
      } finally {
        setBusy(false)
      }
    },
    [router, toast],
  )

  return {
    busy,
    startBot: (botId: string, mode: BattleModeKey, categoryId: string) =>
      run(() => battleApi.createBot(botId, mode, categoryId)),
    startChallenge: (mode: BattleModeKey, categoryId: string, rated: boolean) =>
      run(() => battleApi.createChallenge(mode, categoryId, rated)),
  }
}
