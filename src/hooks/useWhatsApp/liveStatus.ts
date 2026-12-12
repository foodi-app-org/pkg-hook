/** Legacy dashboard socket events that change the session view. */
export type WhatsAppLiveChange = 'status' | 'qr'

/**
 * Maps a message of the service's dashboard socket to what must be refetched.
 * The payload's QR is never kept: the view refetches it through /api/qr.
 * @param data Raw socket message.
 * @returns The change to refetch, or null when the message is not relevant.
 */
export function whatsappLiveChange(data: unknown): WhatsAppLiveChange | null {
  if (typeof data !== 'string') return null
  let payload: unknown
  try {
    payload = JSON.parse(data)
  } catch {
    return null
  }
  if (typeof payload !== 'object' || payload === null) return null
  const event = (payload as { event?: unknown }).event
  return event === 'status' || event === 'qr' ? event : null
}

/** Polling while live updates flow is only a safety net. */
export const LIVE_STATUS_POLL_INTERVAL = 15_000
export const FALLBACK_STATUS_POLL_INTERVAL = 3_000
