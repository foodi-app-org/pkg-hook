'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import {
  FALLBACK_STATUS_POLL_INTERVAL,
  LIVE_STATUS_POLL_INTERVAL,
  whatsappLiveChange,
} from './liveStatus'
import { whatsappKeys } from './useWhatsApp'

const API_URL =
  process.env.NEXT_PUBLIC_WHATSAPP_API_URL ??
  'http://localhost:3001'

const WS_URL =
  process.env.NEXT_PUBLIC_WHATSAPP_WS_URL ??
  API_URL.replace(/^http/, 'ws').replace(/\/+$/, '')

const RECONNECT_MS = 3000

/**
 * Live session updates for the dashboard: each status/QR event of the
 * service's socket refetches the state (it is never derived from the event).
 * Returns the polling interval to use: long while the socket is open, short
 * while it is down.
 * @returns Whether the socket is open and the polling interval to use.
 */
export function useWhatsAppLiveStatus(): { live: boolean, pollIntervalMs: number } {
  const queryClient = useQueryClient()
  const [live, setLive] = useState(false)

  useEffect(() => {
    let socket: WebSocket | undefined
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined
    let stopped = false

    const connect = (): void => {
      if (stopped) return
      try {
        socket = new WebSocket(WS_URL)
      } catch {
        reconnectTimer = setTimeout(connect, RECONNECT_MS)
        return
      }
      socket.onopen = () => {
        setLive(true)
        // Anything missed while disconnected.
        void queryClient.invalidateQueries({ queryKey: whatsappKeys.status(), exact: true })
      }
      socket.onmessage = (event: MessageEvent) => {
        const change = whatsappLiveChange(event.data)
        if (!change) return
        void queryClient.invalidateQueries({ queryKey: whatsappKeys.status(), exact: true })
        if (change === 'qr') void queryClient.invalidateQueries({ queryKey: whatsappKeys.qr(), exact: true })
      }
      socket.onclose = () => {
        setLive(false)
        if (!stopped) reconnectTimer = setTimeout(connect, RECONNECT_MS)
      }
      socket.onerror = () => {
        socket?.close()
      }
    }

    connect()
    return () => {
      stopped = true
      if (reconnectTimer) clearTimeout(reconnectTimer)
      socket?.close()
    }
  }, [queryClient])

  return { live, pollIntervalMs: live ? LIVE_STATUS_POLL_INTERVAL : FALLBACK_STATUS_POLL_INTERVAL }
}
