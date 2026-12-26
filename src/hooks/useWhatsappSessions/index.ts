import { gql, useApolloClient, useLazyQuery, useMutation, useQuery } from '@apollo/client'
import { useEffect, useRef, useState } from 'react'

export type WhatsappSessionScope = 'USER' | 'STORE'

/** Detailed lifecycle phase reported by the backend (null with older services). */
export type WhatsappSessionPhase =
  | 'stopped'
  | 'queued'
  | 'starting'
  | 'qr_required'
  | 'authenticated'
  | 'ready'
  | 'reconnecting'
  | 'reauth_required'
  | 'error'

export interface WhatsappSender {
  id: string
  scope: WhatsappSessionScope
  label: string
  phone: string | null
  status: string
  ready: boolean
  qr: string | null
  canManage: boolean
  lastStatusAt: string | null
  phase: WhatsappSessionPhase | null
  linked: boolean | null
  qrGeneration: number | null
  reauthRequired: boolean
  nextRetryAt: string | null
  notice: string | null
  /** Messages seen by the session since the service started (null with older services). */
  incomingMessages: number | null
  outgoingMessages: number | null
  /** Cause of the last failure (e.g. PROFILE_LOCKED, CONFLICT); null when none. */
  failureKind?: string | null
  /** `degraded`: WhatsApp opened but without connectivity (e.g. no internet). */
  health?: 'ok' | 'degraded' | null
}

/** Manual send outcome. `UNCONFIRMED`: it may have been delivered, never resend blindly. */
export interface WhatsappSendResult {
  success: boolean
  code: string | null
  message: string
}

export interface WhatsappCampaignResult extends WhatsappSendResult {
  campaignId: number | null
  totalContacts: number
  queued: number
}

const SENDER_FIELDS = 'id scope label phone status ready qr canManage lastStatusAt phase linked qrGeneration reauthRequired nextRetryAt notice incomingMessages outgoingMessages failureKind health'

export const SEND_STORE_WHATSAPP_MESSAGE = gql`
  mutation sendStoreWhatsappMessage($phone: String!, $message: String!, $image: Upload) {
    sendStoreWhatsappMessage(phone: $phone, message: $message, image: $image) { success code message }
  }
`

export const SEND_STORE_WHATSAPP_CAMPAIGN = gql`
  mutation sendStoreWhatsappCampaign($phones: [String!]!, $message: String!, $name: String, $image: Upload) {
    sendStoreWhatsappCampaign(phones: $phones, message: $message, name: $name, image: $image) { success code message campaignId totalContacts queued }
  }
`

export const GET_WHATSAPP_SENDERS = gql`
  query whatsappSenders { whatsappSenders { ${SENDER_FIELDS} } }
`

export const GET_WHATSAPP_SESSION = gql`
  query whatsappSession($id: ID!) { whatsappSession(id: $id) { ${SENDER_FIELDS} } }
`

export const LINK_WHATSAPP_SESSION = gql`
  mutation linkWhatsappSession($scope: WhatsappSessionScope!) { linkWhatsappSession(scope: $scope) { ${SENDER_FIELDS} } }
`

export const DISCONNECT_WHATSAPP_SESSION = gql`
  mutation disconnectWhatsappSession($id: ID!) { disconnectWhatsappSession(id: $id) { ${SENDER_FIELDS} } }
`

export const CANCEL_WHATSAPP_LINK = gql`
  mutation cancelWhatsappLink($id: ID!) { cancelWhatsappLink(id: $id) { ${SENDER_FIELDS} } }
`

export const RECONNECT_WHATSAPP_SESSION = gql`
  mutation reconnectWhatsappSession($id: ID!) { reconnectWhatsappSession(id: $id) { ${SENDER_FIELDS} } }
`

/** Invalidation events (no QR or phone): the client refetches the authorized query. */
export const WHATSAPP_SESSION_CHANGED = gql`
  subscription whatsappSessionChanged($storeId: String!) {
    whatsappSessionChanged(storeId: $storeId) {
      eventId
      eventType
      storeId
      sessionId
      phase
      qrGeneration
      sequence
      occurredAt
    }
  }
`

export type WhatsappRealtimeState = 'idle' | 'connecting' | 'live' | 'reconnecting'

export interface WhatsappSessionChangedEvent {
  storeId: string
  eventType: string
  sequence: number | null
}

/**
 * Decides whether a realtime event must refresh the senders: events of other
 * stores, duplicates and out-of-order events are ignored; READY (after every
 * (re)connection) always resyncs and restarts the sequence.
 * @param storeId Active store.
 * @returns Function that answers true when the list must be refetched.
 */
export const createWhatsappEventFilter = (storeId: string): ((event: WhatsappSessionChangedEvent | null | undefined) => boolean) => {
  let lastSequence = 0
  return (event) => {
    if (event?.storeId !== storeId) return false
    // A notice, not a state change: the MESSAGE_ACTIVITY that accompanies it refreshes the counters.
    if (event.eventType === 'MESSAGE_RECEIVED' || event.eventType === 'MESSAGE_SENT') return false
    if (event.eventType === 'READY') {
      lastSequence = 0
      return true
    }
    if (typeof event.sequence === 'number') {
      if (event.sequence <= lastSequence) return false
      lastSequence = event.sequence
    }
    return true
  }
}

/**
 * Reconnection delay of the realtime channel (exponential, max 30 s).
 * @param attempt Consecutive failed attempts.
 * @returns Delay in milliseconds.
 */
export const whatsappRealtimeRetryDelay = (attempt: number): number => Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5))

type RealtimeClient = ReturnType<typeof useApolloClient>

/**
 * Keeps one `whatsappSessionChanged` subscription open: reconnects with
 * backoff and stops for good on permission or tenant errors.
 * @param root0 Options.
 * @param root0.client Apollo client.
 * @param root0.query Subscription document (each consumer selects its fields).
 * @param root0.storeId Active store.
 * @param root0.onEvent Receives each event of the subscription.
 * @param root0.onState Receives the channel state.
 * @returns Function that closes the channel.
 */
export const openWhatsappRealtime = <T>({
  client, query, storeId, onEvent, onState
}: {
  client: RealtimeClient
  query: ReturnType<typeof gql>
  storeId: string
  onEvent: (event: T | null | undefined) => void
  onState?: (state: WhatsappRealtimeState) => void
}): (() => void) => {
  let disposed = false
  let attempt = 0
  let retry: ReturnType<typeof setTimeout> | null = null
  let current: { unsubscribe: () => void } | null = null

  const schedule = (): void => {
    if (disposed) return
    current = null
    onState?.('reconnecting')
    const delay = whatsappRealtimeRetryDelay(attempt)
    attempt += 1
    retry = setTimeout(connect, delay)
  }
  /** Opens the subscription. */
  function connect (): void {
    if (disposed) return
    onState?.(attempt === 0 ? 'connecting' : 'reconnecting')
    current = client.subscribe<{ whatsappSessionChanged: T }>({ query, variables: { storeId } }).subscribe({
      next: ({ data: payload }) => {
        attempt = 0
        onState?.('live')
        onEvent(payload?.whatsappSessionChanged)
      },
      error: (subscriptionError: unknown) => {
        // No permission or invalid store: retrying does not fix it.
        const text = JSON.stringify(subscriptionError ?? {}) + String((subscriptionError as Error)?.message ?? '')
        if (/FORBIDDEN|TENANT_ACCESS_DENIED|INVALID_TENANT|UNAUTHENTICATED/i.test(text)) {
          disposed = true
          onState?.('idle')
          return
        }
        schedule()
      },
      complete: () => { schedule() }
    })
  }
  connect()
  return () => {
    disposed = true
    if (retry) clearTimeout(retry)
    current?.unsubscribe()
  }
}

const PHASES_IN_PROGRESS = new Set<WhatsappSessionPhase>(['queued', 'starting', 'qr_required', 'authenticated', 'reconnecting'])

/**
 * True while the session moves towards ready (QR shown, syncing, recovering).
 * @param sender Session as returned by the backend.
 * @returns Whether a person should wait instead of acting.
 */
export const isWhatsappSessionInProgress = (sender: Pick<WhatsappSender, 'phase' | 'status'> | null): boolean => {
  if (!sender) return false
  if (sender.phase) return PHASES_IN_PROGRESS.has(sender.phase)
  return sender.status === 'connecting' || sender.status === 'qr_pending' || sender.status === 'authenticated'
}

/**
 * True while linking can be given up: in progress and no phone accepted yet.
 * A linked session that is recovering is not an attempt to link, and older
 * services (which do not report `linked`) cannot cancel.
 * @param sender Session as returned by the backend.
 * @returns Whether to offer "cancel".
 */
export const canCancelWhatsappLink = (sender: Pick<WhatsappSender, 'phase' | 'status' | 'linked' | 'qr' | 'canManage'> | null): boolean => {
  if (!sender?.canManage || !isWhatsappSessionInProgress(sender) || sender.phase === 'authenticated') return false
  // A QR on a linked session: WhatsApp rejected its credentials, it is being linked again.
  return sender.linked === false || (sender.linked === true && Boolean(sender.qr))
}

/**
 * WhatsApp senders available to the user in the active store
 * ("Mi WhatsApp" and, with permission, "WhatsApp del comercio").
 *
 * With `storeId` the list follows the `whatsappSessionChanged` subscription
 * (status changes reach every authorized employee without reloading); the
 * polling interval is only a fallback while the realtime channel is down.
 * @param root0 Options.
 * @param root0.skip Skips the query and the subscription.
 * @param root0.pollIntervalMs Fallback refresh while realtime is not live (0 = none).
 * @param root0.storeId Active store (enables realtime).
 * @returns Senders, realtime channel state and refetch.
 */
export const useWhatsappSenders = ({
  skip = false,
  pollIntervalMs = 0,
  storeId = null
}: { skip?: boolean, pollIntervalMs?: number, storeId?: string | null } = {}) => {
  const client = useApolloClient()
  const [realtime, setRealtime] = useState<WhatsappRealtimeState>('idle')
  const live = realtime === 'live'

  const { data, loading, error, refetch } = useQuery<{ whatsappSenders: WhatsappSender[] }>(GET_WHATSAPP_SENDERS, {
    skip,
    pollInterval: live ? 0 : pollIntervalMs,
    fetchPolicy: 'network-only',
    notifyOnNetworkStatusChange: false
  })

  const refetchRef = useRef(refetch)
  refetchRef.current = refetch

  useEffect(() => {
    if (skip || !storeId) {
      setRealtime('idle')
      return undefined
    }
    const accept = createWhatsappEventFilter(storeId)
    let pending: ReturnType<typeof setTimeout> | null = null
    const close = openWhatsappRealtime<WhatsappSessionChangedEvent>({
      client,
      query: WHATSAPP_SESSION_CHANGED,
      storeId,
      onState: setRealtime,
      onEvent: (event) => {
        if (!accept(event)) return
        // A burst of events (QR renewed, authenticated, ready) becomes one refetch.
        if (pending) clearTimeout(pending)
        pending = setTimeout(() => { void refetchRef.current().catch(() => undefined) }, 150)
      }
    })
    return () => {
      if (pending) clearTimeout(pending)
      close()
    }
  }, [client, skip, storeId])

  const senders = data?.whatsappSenders ?? []

  return {
    senders,
    mine: senders.find(sender => sender.scope === 'USER') ?? null,
    store: senders.find(sender => sender.scope === 'STORE') ?? null,
    loading,
    error,
    refetch,
    realtime
  }
}

export const useWhatsappSessionActions = () => {
  const options = { refetchQueries: ['whatsappSenders'], errorPolicy: 'none' as const }
  const [linkMutation, linkState] = useMutation(LINK_WHATSAPP_SESSION, options)
  const [disconnectMutation, disconnectState] = useMutation(DISCONNECT_WHATSAPP_SESSION, options)
  const [cancelMutation, cancelState] = useMutation(CANCEL_WHATSAPP_LINK, options)
  const [reconnectMutation, reconnectState] = useMutation(RECONNECT_WHATSAPP_SESSION, options)

  return {
    link: async (scope: WhatsappSessionScope): Promise<WhatsappSender> =>
      (await linkMutation({ variables: { scope } })).data.linkWhatsappSession,
    /**
     * Unlinks the device (removes the stored credentials).
     * @param id Session id.
     * @returns Updated session (with `notice` when WhatsApp did not confirm it).
     */
    disconnect: async (id: string): Promise<WhatsappSender> =>
      (await disconnectMutation({ variables: { id } })).data.disconnectWhatsappSession,
    /**
     * Gives up linking. If the phone had already accepted the code it stays
     * linked and `notice` says so.
     * @param id Session id.
     * @returns Updated session.
     */
    cancel: async (id: string): Promise<WhatsappSender> =>
      (await cancelMutation({ variables: { id } })).data.cancelWhatsappLink,
    /** Apart from `loading`: linking can be cancelled while its request is still running. */
    cancelling: cancelState.loading,
    reconnect: async (id: string): Promise<WhatsappSender> =>
      (await reconnectMutation({ variables: { id } })).data.reconnectWhatsappSession,
    loading: linkState.loading || disconnectState.loading || reconnectState.loading
  }
}

/** Same limits as the backend and the WhatsApp service. */
export const WHATSAPP_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const MAX_WHATSAPP_IMAGE_BYTES = 5 * 1024 * 1024
export const MAX_WHATSAPP_CAPTION_LENGTH = 1024
export const MAX_WHATSAPP_TEXT_LENGTH = 4096

/**
 * Client-side check before uploading (the backend and the service check the
 * real content again).
 * @param file Selected image.
 * @returns The problem to show, or null if acceptable.
 */
export const whatsappImageProblem = (file: Pick<File, 'type' | 'size'>): string | null => {
  if (!(WHATSAPP_IMAGE_TYPES as readonly string[]).includes(file.type)) return 'Solo se admiten imágenes JPG, PNG o WebP.'
  if (file.size === 0) return 'La imagen está vacía.'
  if (file.size > MAX_WHATSAPP_IMAGE_BYTES) return 'La imagen supera 5 MB.'
  return null
}

/**
 * Manual messages and campaigns from the store's WhatsApp. The outcome is the
 * backend's real result (`success: false` with a code is not thrown). With an
 * image (JPG/PNG/WebP, ≤ 5 MB) the message is its caption (≤ 1024).
 * @returns Send functions and their pending state.
 */
export const useStoreWhatsappMessaging = () => {
  const [messageMutation, messageState] = useMutation<{ sendStoreWhatsappMessage: WhatsappSendResult }>(SEND_STORE_WHATSAPP_MESSAGE, { errorPolicy: 'none' })
  const [campaignMutation, campaignState] = useMutation<{ sendStoreWhatsappCampaign: WhatsappCampaignResult }>(SEND_STORE_WHATSAPP_CAMPAIGN, { errorPolicy: 'none' })

  return {
    sendMessage: async (phone: string, message: string, image?: File | null): Promise<WhatsappSendResult> => {
      const result = (await messageMutation({ variables: { phone, message, image: image ?? null } })).data?.sendStoreWhatsappMessage
      if (!result) throw new Error('El servidor no devolvió el resultado del envío.')
      return result
    },
    sendCampaign: async (phones: string[], message: string, name?: string, image?: File | null): Promise<WhatsappCampaignResult> => {
      const result = (await campaignMutation({ variables: { phones, message, name: name ?? null, image: image ?? null } })).data?.sendStoreWhatsappCampaign
      if (!result) throw new Error('El servidor no devolvió el resultado de la campaña.')
      return result
    },
    sendingMessage: messageState.loading,
    sendingCampaign: campaignState.loading
  }
}

export interface WhatsappContact {
  phone: string
  /** As it would be stored in clients. */
  displayPhone: string
  name: string | null
  pushname: string | null
  saved: boolean
  alreadyClient: boolean
}

export interface WhatsappContactsResult {
  success: boolean
  code: string | null
  message: string
  contacts: WhatsappContact[]
}

export interface WhatsappContactImportResult {
  success: boolean
  code: string | null
  message: string
  created: number
  skipped: number
  invalid: number
}

export const STORE_WHATSAPP_CONTACTS = gql`
  query storeWhatsappContacts {
    storeWhatsappContacts { success code message contacts { phone displayPhone name pushname saved alreadyClient } }
  }
`

export const IMPORT_STORE_WHATSAPP_CONTACTS = gql`
  mutation importStoreWhatsappContacts($phones: [String!]!) {
    importStoreWhatsappContacts(phones: $phones) { success code message created skipped invalid }
  }
`

/**
 * Name to show for a contact: address book, then profile, then the number.
 * @param contact Contact as returned by the backend.
 * @returns Label.
 */
export const whatsappContactLabel = (contact: Pick<WhatsappContact, 'name' | 'pushname' | 'displayPhone'>): string =>
  contact.name ?? contact.pushname ?? contact.displayPhone

/**
 * Reads the store's WhatsApp contacts on demand (never cached: personal
 * data) and imports the selected ones as clients.
 * @returns Load and import actions with their state.
 */
export const useStoreWhatsappContacts = () => {
  const [load, query] = useLazyQuery<{ storeWhatsappContacts: WhatsappContactsResult }>(STORE_WHATSAPP_CONTACTS, {
    fetchPolicy: 'no-cache',
    errorPolicy: 'none'
  })
  const [importMutation, importState] = useMutation<{ importStoreWhatsappContacts: WhatsappContactImportResult }>(IMPORT_STORE_WHATSAPP_CONTACTS, { errorPolicy: 'none' })

  return {
    loadContacts: async (): Promise<WhatsappContactsResult> => {
      const response = await load()
      if (response.error) throw response.error
      const result = response.data?.storeWhatsappContacts
      if (!result) throw new Error('El servidor no devolvió los contactos.')
      return result
    },
    importContacts: async (phones: string[]): Promise<WhatsappContactImportResult> => {
      const result = (await importMutation({ variables: { phones } })).data?.importStoreWhatsappContacts
      if (!result) throw new Error('El servidor no devolvió el resultado de la importación.')
      return result
    },
    loadingContacts: query.loading,
    importing: importState.loading
  }
}

export type WhatsappRecipientSource = 'CLIENTS' | 'WHATSAPP'

export interface WhatsappRecipient {
  id: string
  name: string | null
  displayPhone: string
  /** Number to send to (+57…); null when the service cannot deliver to it. */
  phone: string | null
  sendable: boolean
  /** WhatsApp source only: saved in the phone's address book. */
  saved: boolean | null
}

export interface WhatsappRecipientsResult {
  success: boolean
  code: string | null
  message: string
  recipients: WhatsappRecipient[]
  truncated: boolean
}

export const WHATSAPP_RECIPIENTS = gql`
  query whatsappRecipients($source: WhatsappRecipientSource!, $search: String, $limit: Int) {
    whatsappRecipients(source: $source, search: $search, limit: $limit) {
      success code message truncated
      recipients { id name displayPhone phone sendable saved }
    }
  }
`

/** Max recipients per request (same bound as a campaign). */
export const MAX_WHATSAPP_RECIPIENTS = 1000

/**
 * Recipients for the store's WhatsApp: clients or WhatsApp contacts, searched
 * on the server (debounced). Never cached: personal data.
 * @param root0 Options.
 * @param root0.source Clients of the store or WhatsApp contacts.
 * @param root0.search Name or number to search.
 * @param root0.limit Max recipients returned.
 * @param root0.skip Do not query.
 * @param root0.debounceMs Wait after typing before querying.
 * @returns Result, loading, error and refetch.
 */
export const useWhatsappRecipients = ({
  source,
  search = '',
  limit = 200,
  skip = false,
  debounceMs = 300
}: { source: WhatsappRecipientSource, search?: string, limit?: number, skip?: boolean, debounceMs?: number }) => {
  const [term, setTerm] = useState(search.trim())
  useEffect(() => {
    const timer = setTimeout(() => { setTerm(search.trim()) }, debounceMs)
    return () => { clearTimeout(timer) }
  }, [search, debounceMs])

  const { data, loading, error, refetch } = useQuery<{ whatsappRecipients: WhatsappRecipientsResult }>(WHATSAPP_RECIPIENTS, {
    variables: { source, search: term, limit },
    skip,
    fetchPolicy: 'no-cache',
    notifyOnNetworkStatusChange: true
  })

  return {
    result: data?.whatsappRecipients ?? null,
    loading: loading || term !== search.trim(),
    error: error ?? null,
    refetch: async () => { await refetch() }
  }
}

/** Message received by the store's WhatsApp (only for whoever manages it). */
export interface WhatsappIncomingMessage {
  id: string
  /** Sender's number (digits); null when WhatsApp hides it. */
  phone: string | null
  senderName: string | null
  text: string
  media: string | null
  receivedAt: string
  /** Sale code found in the text (T-12345678), if any. */
  saleCode: string | null
}

export const WHATSAPP_INCOMING_MESSAGES = gql`
  subscription whatsappIncomingMessages($storeId: String!) {
    whatsappSessionChanged(storeId: $storeId) {
      eventId
      eventType
      storeId
      scope
      message { id phone senderName text media receivedAt saleCode }
    }
  }
`

interface IncomingMessageEvent {
  eventType: string
  storeId: string
  scope: WhatsappSessionScope | null
  message: WhatsappIncomingMessage | null
}

/** Message sent from the store's WhatsApp: `senderName` is the recipient's contact name. */
export type WhatsappOutgoingMessage = WhatsappIncomingMessage

type WhatsappMessageEventType = 'MESSAGE_RECEIVED' | 'MESSAGE_SENT'

/**
 * Picks the messages of one notice type from the store's session, once each.
 * @param eventType Notice to pick.
 * @param storeId Active store.
 * @returns Function that returns the message to show, or null.
 */
const createMessageNoticeFilter = (eventType: WhatsappMessageEventType, storeId: string): ((event: IncomingMessageEvent | null | undefined) => WhatsappIncomingMessage | null) => {
  const seen: string[] = []
  return (event) => {
    if (event?.eventType !== eventType || event.storeId !== storeId || event.scope !== 'STORE' || !event.message) return null
    if (seen.includes(event.message.id)) return null
    seen.push(event.message.id)
    if (seen.length > 200) seen.shift()
    return event.message
  }
}

export const createIncomingMessageFilter = (storeId: string) => createMessageNoticeFilter('MESSAGE_RECEIVED', storeId)

export const createOutgoingMessageFilter = (storeId: string) => createMessageNoticeFilter('MESSAGE_SENT', storeId)

interface WhatsappMessageNoticeOptions {
  eventType: WhatsappMessageEventType
  storeId: string | null
  skip: boolean
  onMessage: (message: WhatsappIncomingMessage) => void
}

/**
 * Realtime notices of one type for the store's WhatsApp. Only for whoever manages it.
 * @param root0
 * @param root0.eventType
 * @param root0.storeId
 * @param root0.skip
 * @param root0.onMessage
 * @returns Estado de la conexión en tiempo real.
 */
const useWhatsappMessageNotices = ({ eventType, storeId, skip, onMessage }: WhatsappMessageNoticeOptions) => {
  const client = useApolloClient()
  const [realtime, setRealtime] = useState<WhatsappRealtimeState>('idle')
  const onMessageRef = useRef(onMessage)
  onMessageRef.current = onMessage

  useEffect(() => {
    if (skip || !storeId) {
      setRealtime('idle')
      return undefined
    }
    const pick = createMessageNoticeFilter(eventType, storeId)
    return openWhatsappRealtime<IncomingMessageEvent>({
      client,
      query: WHATSAPP_INCOMING_MESSAGES,
      storeId,
      onState: setRealtime,
      onEvent: (event) => {
        const message = pick(event)
        if (message) onMessageRef.current(message)
      }
    })
  }, [client, eventType, skip, storeId])

  return { realtime }
}

/**
 * Listens to the messages people send to the store's WhatsApp. The backend
 * only delivers them to whoever manages that WhatsApp; nothing is stored.
 * @param root0 Options.
 * @param root0.storeId Active store.
 * @param root0.skip Do not listen (no permission, no store).
 * @param root0.onMessage Receives each new message.
 * @returns Realtime channel state.
 */
export const useWhatsappIncomingMessages = ({
  storeId, skip = false, onMessage
}: { storeId: string | null, skip?: boolean, onMessage: (message: WhatsappIncomingMessage) => void }) =>
  useWhatsappMessageNotices({ eventType: 'MESSAGE_RECEIVED', storeId, skip, onMessage })

/**
 * Listens to the messages the store's WhatsApp sends (recipient and text). Same
 * permission and storage rules as the incoming ones.
 * @param root0 Options.
 * @param root0.storeId Active store.
 * @param root0.skip Do not listen (no permission, no store).
 * @param root0.onMessage Receives each sent message.
 * @returns Realtime channel state.
 */
export const useWhatsappOutgoingMessages = ({
  storeId, skip = false, onMessage
}: { storeId: string | null, skip?: boolean, onMessage: (message: WhatsappOutgoingMessage) => void }) =>
  useWhatsappMessageNotices({ eventType: 'MESSAGE_SENT', storeId, skip, onMessage })
