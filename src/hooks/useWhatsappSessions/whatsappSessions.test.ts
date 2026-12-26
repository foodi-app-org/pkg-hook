import {
  WHATSAPP_RECIPIENTS,
  IMPORT_STORE_WHATSAPP_CONTACTS,
  STORE_WHATSAPP_CONTACTS,
  whatsappContactLabel,
  MAX_WHATSAPP_IMAGE_BYTES,
  SEND_STORE_WHATSAPP_CAMPAIGN,
  SEND_STORE_WHATSAPP_MESSAGE,
  whatsappImageProblem,
  createWhatsappEventFilter,
  createIncomingMessageFilter,
  createOutgoingMessageFilter,
  openWhatsappRealtime,
  WHATSAPP_INCOMING_MESSAGES,
  canCancelWhatsappLink,
  isWhatsappSessionInProgress,
  whatsappRealtimeRetryDelay
} from './index'

describe('useWhatsappSessions · tiempo real', () => {
  it('descarta eventos de otro comercio, duplicados y desordenados', () => {
    const accept = createWhatsappEventFilter('store-a')
    expect(accept({ storeId: 'store-b', eventType: 'STATUS_CHANGED', sequence: 1 })).toBe(false)
    expect(accept({ storeId: 'store-a', eventType: 'STATUS_CHANGED', sequence: 5 })).toBe(true)
    expect(accept({ storeId: 'store-a', eventType: 'STATUS_CHANGED', sequence: 5 })).toBe(false)
    expect(accept({ storeId: 'store-a', eventType: 'QR_UPDATED', sequence: 4 })).toBe(false)
    expect(accept({ storeId: 'store-a', eventType: 'QR_UPDATED', sequence: 6 })).toBe(true)
    expect(accept(null)).toBe(false)
  })

  it('READY resincroniza y reinicia la secuencia (el servicio se reinició)', () => {
    const accept = createWhatsappEventFilter('store-a')
    accept({ storeId: 'store-a', eventType: 'STATUS_CHANGED', sequence: 40 })
    expect(accept({ storeId: 'store-a', eventType: 'READY', sequence: null })).toBe(true)
    expect(accept({ storeId: 'store-a', eventType: 'STATUS_CHANGED', sequence: 1 })).toBe(true)
  })

  it('cancelar: solo mientras se vincula y antes de que el teléfono acepte', () => {
    const base = { status: 'connecting', linked: false, qr: null, canManage: true } as const
    for (const phase of ['queued', 'starting', 'qr_required', 'reconnecting'] as const) {
      expect(canCancelWhatsappLink({ ...base, phase })).toBe(true)
      expect(canCancelWhatsappLink({ ...base, phase, canManage: false })).toBe(false)
      // Linked and recovering, or an older service that does not say.
      expect(canCancelWhatsappLink({ ...base, phase, linked: true })).toBe(false)
      expect(canCancelWhatsappLink({ ...base, phase, linked: null })).toBe(false)
    }
    for (const phase of ['stopped', 'authenticated', 'ready', 'reauth_required', 'error'] as const) {
      expect(canCancelWhatsappLink({ ...base, phase })).toBe(false)
    }
    expect(canCancelWhatsappLink({ ...base, phase: 'qr_required', linked: true, qr: 'QR' })).toBe(true)
    expect(canCancelWhatsappLink(null)).toBe(false)
  })

  it('reconexión con backoff acotado', () => {
    expect([0, 1, 2, 5, 9].map(whatsappRealtimeRetryDelay)).toEqual([1000, 2000, 4000, 30_000, 30_000])
  })

  it('identifica sesiones en curso por fase (y por estado con servicios anteriores)', () => {
    expect(isWhatsappSessionInProgress({ phase: 'authenticated', status: 'authenticated' })).toBe(true)
    expect(isWhatsappSessionInProgress({ phase: 'reauth_required', status: 'disconnected' })).toBe(false)
    expect(isWhatsappSessionInProgress({ phase: null, status: 'qr_pending' })).toBe(true)
    expect(isWhatsappSessionInProgress(null)).toBe(false)
  })
})

describe('useWhatsappSessions · imagen', () => {
  it('valida tipo y tamaño antes de subir', () => {
    expect(whatsappImageProblem({ type: 'image/png', size: 10 })).toBeNull()
    expect(whatsappImageProblem({ type: 'image/webp', size: MAX_WHATSAPP_IMAGE_BYTES })).toBeNull()
    expect(whatsappImageProblem({ type: 'image/gif', size: 10 })).toBe('Solo se admiten imágenes JPG, PNG o WebP.')
    expect(whatsappImageProblem({ type: 'image/svg+xml', size: 10 })).toBe('Solo se admiten imágenes JPG, PNG o WebP.')
    expect(whatsappImageProblem({ type: 'image/jpeg', size: 0 })).toBe('La imagen está vacía.')
    expect(whatsappImageProblem({ type: 'image/jpeg', size: MAX_WHATSAPP_IMAGE_BYTES + 1 })).toBe('La imagen supera 5 MB.')
  })

  it('las mutaciones envían la imagen como Upload', () => {
    expect(SEND_STORE_WHATSAPP_MESSAGE.loc?.source.body).toContain('image: $image')
    expect(SEND_STORE_WHATSAPP_MESSAGE.loc?.source.body).toContain('$image: Upload')
    expect(SEND_STORE_WHATSAPP_CAMPAIGN.loc?.source.body).toContain('image: $image')
  })
})

describe('useWhatsappSessions · contactos', () => {
  it('etiqueta: agenda, luego perfil, luego número', () => {
    expect(whatsappContactLabel({ name: 'Ana', pushname: 'Anita', displayPhone: '3001112233' })).toBe('Ana')
    expect(whatsappContactLabel({ name: null, pushname: 'Anita', displayPhone: '3001112233' })).toBe('Anita')
    expect(whatsappContactLabel({ name: null, pushname: null, displayPhone: '3001112233' })).toBe('3001112233')
  })

  it('consulta y mutación piden los campos que usa el panel', () => {
    expect(STORE_WHATSAPP_CONTACTS.loc?.source.body).toContain('alreadyClient')
    expect(IMPORT_STORE_WHATSAPP_CONTACTS.loc?.source.body).toContain('importStoreWhatsappContacts(phones: $phones) { success code message created skipped invalid }')
  })
})

describe('useWhatsappSessions · destinatarios', () => {
  it('la consulta pide lo que necesita el selector, incluido si se puede enviar', () => {
    const body = WHATSAPP_RECIPIENTS.loc?.source.body ?? ''
    expect(body).toContain('whatsappRecipients(source: $source, search: $search, limit: $limit)')
    expect(body).toContain('recipients { id name displayPhone phone sendable saved }')
    expect(body).toContain('truncated')
  })
})

describe('useWhatsappSessions · mensajes recibidos', () => {
  const message = { id: 'm1', phone: '573009998877', senderName: 'Ana', text: 'Hola T-61449539', media: null, receivedAt: '2026-12-05T10:00:00.000Z', saleCode: 'T-61449539' }
  const received = (overrides: Record<string, unknown> = {}) => ({ eventType: 'MESSAGE_RECEIVED', storeId: 'store-a', scope: 'STORE' as const, message, ...overrides })

  it('un mensaje recibido no refresca la lista de sesiones', () => {
    const accept = createWhatsappEventFilter('store-a')
    expect(accept({ storeId: 'store-a', eventType: 'MESSAGE_RECEIVED', sequence: 3 })).toBe(false)
    expect(accept({ storeId: 'store-a', eventType: 'MESSAGE_ACTIVITY', sequence: 4 })).toBe(true)
  })

  it('solo mensajes del WhatsApp del comercio activo, una vez cada uno', () => {
    const pick = createIncomingMessageFilter('store-a')
    expect(pick(received({ storeId: 'store-b' }))).toBeNull()
    expect(pick(received({ scope: 'USER' }))).toBeNull()
    expect(pick(received({ eventType: 'MESSAGE_ACTIVITY' }))).toBeNull()
    expect(pick(received({ message: null }))).toBeNull()
    expect(pick(null)).toBeNull()
    expect(pick(received())).toEqual(message)
    expect(pick(received())).toBeNull()
    expect(pick(received({ message: { ...message, id: 'm2' } }))).toMatchObject({ id: 'm2' })
  })

  it('mensajes enviados: solo MESSAGE_SENT del comercio, con destinatario en senderName', () => {
    const pick = createOutgoingMessageFilter('store-a')
    const sent = { ...message, id: 'true_1', senderName: 'Ana' }
    expect(pick({ eventType: 'MESSAGE_RECEIVED', storeId: 'store-a', scope: 'STORE', message: sent })).toBeNull()
    expect(pick({ eventType: 'MESSAGE_SENT', storeId: 'store-b', scope: 'STORE', message: sent })).toBeNull()
    expect(pick({ eventType: 'MESSAGE_SENT', storeId: 'store-a', scope: 'STORE', message: sent })).toEqual(sent)
    expect(pick({ eventType: 'MESSAGE_SENT', storeId: 'store-a', scope: 'STORE', message: sent })).toBeNull()
  })

  it('la suscripción pide remitente, texto y código de venta', () => {
    const text = WHATSAPP_INCOMING_MESSAGES.loc?.source.body ?? ''
    expect(text).toMatch(/message \{ id phone senderName text media receivedAt saleCode \}/)
  })
})

describe('openWhatsappRealtime', () => {
  type Observer = { next: (value: { data: unknown }) => void, error: (error: unknown) => void, complete: () => void }
  const fakeClient = () => {
    const observers: Observer[] = []
    const unsubscribed: number[] = []
    const client = {
      subscribe: () => ({
        subscribe: (observer: Observer) => {
          observers.push(observer)
          const index = observers.length - 1
          return { unsubscribe: () => { unsubscribed.push(index) } }
        }
      })
    }
    return { client: client as never, observers, unsubscribed }
  }

  afterEach(() => { jest.useRealTimers() })

  it('entrega eventos, reconecta con espera y se detiene sin permiso', () => {
    jest.useFakeTimers()
    const { client, observers } = fakeClient()
    const events: unknown[] = []
    const states: string[] = []
    openWhatsappRealtime({ client, query: WHATSAPP_INCOMING_MESSAGES, storeId: 'store-a', onEvent: (event) => { events.push(event) }, onState: (state) => { states.push(state) } })
    observers[0].next({ data: { whatsappSessionChanged: { eventType: 'READY' } } })
    expect(events).toEqual([{ eventType: 'READY' }])
    observers[0].error(new Error('socket closed'))
    expect(observers).toHaveLength(1)
    jest.advanceTimersByTime(1000)
    expect(observers).toHaveLength(2)
    observers[1].error({ extensions: { code: 'FORBIDDEN' } })
    jest.advanceTimersByTime(60_000)
    expect(observers).toHaveLength(2)
    expect(states).toEqual(['connecting', 'live', 'reconnecting', 'reconnecting', 'idle'])
  })

  it('cerrar cancela la suscripción y el reintento pendiente', () => {
    jest.useFakeTimers()
    const { client, observers, unsubscribed } = fakeClient()
    const close = openWhatsappRealtime({ client, query: WHATSAPP_INCOMING_MESSAGES, storeId: 'store-a', onEvent: () => undefined })
    close()
    expect(unsubscribed).toEqual([0])
    observers[0].complete()
    jest.advanceTimersByTime(60_000)
    expect(observers).toHaveLength(1)
  })
})
