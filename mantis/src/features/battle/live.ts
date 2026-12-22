import { useCallback, useEffect, useRef } from 'react'
import { supabase } from '@/lib/supabase'

/**
 * Realtime nudge between the two players of a live battle. It carries no game
 * data: a ping only says "something changed, ask the server", so scores stay
 * server-authoritative and nothing can be forged through it.
 */
export function useBattleChannel(battleId: string, enabled: boolean, onPing: () => void): () => void {
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null)
  const onPingRef = useRef(onPing)
  useEffect(() => {
    onPingRef.current = onPing
  }, [onPing])

  useEffect(() => {
    if (!enabled) return
    const channel = supabase
      .channel(`battle:${battleId}`, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'ping' }, () => onPingRef.current())
      .subscribe()
    channelRef.current = channel
    return () => {
      channelRef.current = null
      supabase.removeChannel(channel)
    }
  }, [battleId, enabled])

  return useCallback(() => {
    channelRef.current?.send({ type: 'broadcast', event: 'ping', payload: {} }).catch(() => {})
  }, [])
}
