import { type ApolloClient, useApolloClient, useMutation, useQuery } from '@apollo/client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { applySessionToFloor } from './cache'
import {
  ADD_TABLE_SESSION_ITEMS, CANCEL_TABLE_SESSION, OPEN_TABLE_SESSION, PRINT_TABLE_BILL, PRINT_TABLE_ORDER, REOPEN_TABLE_SESSION, REPRICE_TABLE_SESSION, REQUEST_TABLE_BILL, TABLE_ACTIVITY,
  ASSIGN_TABLE_SESSION, JOIN_TABLES, MOVE_TABLE_SESSION_ITEMS, TABLE_FLOOR, TABLE_SESSION, TABLE_SESSION_ASSIGNEES, TABLE_SESSION_HISTORY, TRANSFER_TABLE_SESSION, UNLINK_TABLE,
  UPDATE_TABLE_SESSION, VOID_TABLE_SESSION_ITEM
} from './queries'

import type { FloorTable, TableActivityEvent, TableSession, TableSessionResult } from './types'

export * from './types'
export { applySessionToFloor, derivedStatus } from './cache'
export * from './queries'
export { useSaveFloorLayout } from './useSaveFloorLayout'
export * from './taxes'

/**
 * Unique per call: the backend applies a retried request once (idempotency).
 * @returns A new idempotency key.
 */
const requestKey = (): string =>
  `tbl-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`

/**
 * The caller's key when it retries the same request (a lost answer is then applied once); a new one otherwise.
 * @param input - Action input.
 * @param input.requestKey - Key of the caller's attempt.
 * @returns The idempotency key to send.
 */
export const requestKeyFor = (input: { requestKey?: string }): string => input.requestKey ?? requestKey()

/**
 * Every table with its derived status and active tab. Realtime keeps it current (see useTableActivity).
 * @param root0
 * @param root0.skip
 * @returns Floor tables, loading, error and refetch.
 */
export const useTableFloor = ({ skip = false }: { skip?: boolean } = {}) => {
  const { data, loading, error, refetch } = useQuery<{ tableFloor: FloorTable[] }>(TABLE_FLOOR, {
    skip,
    fetchPolicy: 'cache-and-network',
    nextFetchPolicy: 'cache-first',
    notifyOnNetworkStatusChange: false
  })

  return { tables: data?.tableFloor ?? [], loading: loading && !data, error, refetch }
}

export const useTableSession = (sessionId?: string | null) => {
  const { data, loading, error, refetch } = useQuery<{ tableSession: TableSession | null }>(TABLE_SESSION, {
    variables: { sessionId },
    skip: !sessionId,
    fetchPolicy: 'cache-first'
  })

  return { session: data?.tableSession ?? null, loading, error, refetch }
}

export const useTableSessionHistory = ({ tableId, limit = 20, skip = false }: { tableId?: string | null; limit?: number; skip?: boolean } = {}) => {
  const { data, loading, error, refetch } = useQuery<{ tableSessionHistory: TableSession[] }>(TABLE_SESSION_HISTORY, {
    variables: { tableId: tableId ?? null, limit },
    skip,
    fetchPolicy: 'cache-and-network'
  })

  return { sessions: data?.tableSessionHistory ?? [], loading, error, refetch }
}

export interface TableAssignee { userId: string; name: string | null }

/**
 * Candidates to take over a tab. Skip it when the user cannot reassign (the backend denies the query).
 * @param root0 Opciones de la consulta.
 * @param root0.skip Omite la consulta.
 * @returns Candidatos y estado de la consulta.
 */
export const useTableSessionAssignees = ({ skip = false }: { skip?: boolean } = {}) => {
  const { data, loading, error, refetch } = useQuery<{ tableSessionAssignees: TableAssignee[] }>(TABLE_SESSION_ASSIGNEES, {
    skip,
    fetchPolicy: 'cache-and-network'
  })

  return { assignees: data?.tableSessionAssignees ?? [], loading, error, refetch }
}

type Notify = (message: { title: string; description: string; backgroundColor: 'success' | 'error' | 'warning' }) => void

/**
 * Reloads one session from the backend and reconciles the floor (after a conflict).
 * @param client
 * @param sessionId
 */
const reconcile = async (client: ApolloClient<object>, sessionId: string): Promise<void> => {
  try {
    const { data } = await client.query<{ tableSession: TableSession | null }>({ query: TABLE_SESSION, variables: { sessionId }, fetchPolicy: 'network-only' })
    if (data?.tableSession) applySessionToFloor(client.cache, data.tableSession)
  } catch {
    // The next realtime event or floor load reconciles it.
  }
}

/**
 * Table tab actions. Each call:
 * - sends a fresh requestKey (a network retry is applied once by the backend),
 * - is blocked while the same action is in flight (no double taps),
 * - writes the CONFIRMED session into the cache and patches only the affected floor entries,
 * - on a version conflict, reloads that session (other device changed it).
 * @param root0
 * @param root0.sendNotification
 * @returns Resolves when reconciled.
 */
export const useTableSessionActions = ({ sendNotification }: { sendNotification?: Notify } = {}) => {
  const client = useApolloClient()
  const [pending, setPending] = useState<Record<string, boolean>>({})
  const inflight = useRef(new Set<string>())
  const [openMutation] = useMutation<{ openTableSession: TableSessionResult }>(OPEN_TABLE_SESSION)
  const [addMutation] = useMutation<{ addTableSessionItems: TableSessionResult }>(ADD_TABLE_SESSION_ITEMS)
  const [voidMutation] = useMutation<{ voidTableSessionItem: TableSessionResult }>(VOID_TABLE_SESSION_ITEM)
  const [updateMutation] = useMutation<{ updateTableSession: TableSessionResult }>(UPDATE_TABLE_SESSION)
  const [billMutation] = useMutation<{ requestTableBill: TableSessionResult }>(REQUEST_TABLE_BILL)
  const [reopenMutation] = useMutation<{ reopenTableSession: TableSessionResult }>(REOPEN_TABLE_SESSION)
  const [transferMutation] = useMutation<{ transferTableSession: TableSessionResult }>(TRANSFER_TABLE_SESSION)
  const [assignMutation] = useMutation<{ assignTableSession: TableSessionResult }>(ASSIGN_TABLE_SESSION)
  const [joinMutation] = useMutation<{ joinTables: TableSessionResult }>(JOIN_TABLES)
  const [unlinkMutation] = useMutation<{ unlinkTable: TableSessionResult }>(UNLINK_TABLE)
  const [moveItemsMutation] = useMutation<{ moveTableSessionItems: TableSessionResult }>(MOVE_TABLE_SESSION_ITEMS)
  const [cancelMutation] = useMutation<{ cancelTableSession: TableSessionResult }>(CANCEL_TABLE_SESSION)
  const [repriceMutation] = useMutation<{ repriceTableSession: TableSessionResult }>(REPRICE_TABLE_SESSION)
  const [printBillMutation] = useMutation<{ printTableBill: { success: boolean; message?: string | null } }>(PRINT_TABLE_BILL)
  const [printOrderMutation] = useMutation<{ printTableOrder: { success: boolean; message?: string | null } }>(PRINT_TABLE_ORDER)

  const run = useCallback(async (
    action: string,
    key: string,
    execute: () => Promise<TableSessionResult | undefined>,
    options: { previousTableId?: string | null; sessionId?: string | null; successMessage?: string; refetchFloor?: boolean } = {}
  ): Promise<TableSessionResult> => {
    const lock = `${action}:${key}`
    if (inflight.current.has(lock)) return { success: false, message: 'La operación ya está en curso', code: 'IN_FLIGHT', session: null }
    inflight.current.add(lock)
    setPending(state => ({ ...state, [action]: true }))
    try {
      const result = await execute()
      if (!result) throw new Error('Sin respuesta del servidor')
      if (result.success && result.session) {
        applySessionToFloor(client.cache, result.session, options.previousTableId)
        // Group operations change several tables (joined, merged, freed): reload the whole floor.
        if (options.refetchFloor) await client.refetchQueries({ include: [TABLE_FLOOR] })
        if (options.successMessage) sendNotification?.({ title: 'Mesas', description: options.successMessage, backgroundColor: 'success' })
      } else {
        sendNotification?.({ title: 'Mesas', description: result.message, backgroundColor: 'warning' })
        if (result.code === 'TABLE_SESSION_VERSION_CONFLICT' && options.sessionId) await reconcile(client, options.sessionId)
        if (result.code === 'TABLE_ALREADY_OPEN' || result.code === 'TABLE_LINKED') await client.refetchQueries({ include: [TABLE_FLOOR] })
      }

      return result
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No fue posible completar la operación'
      sendNotification?.({ title: 'Mesas', description: message, backgroundColor: 'error' })

      return { success: false, message, code: 'NETWORK_ERROR', session: null }
    } finally {
      inflight.current.delete(lock)
      setPending(state => ({ ...state, [action]: false }))
    }
  }, [client, sendNotification])

  type Versioned = { sessionId: string; expectedVersion?: number | null }

  // open/addItems take the caller's requestKey so a retry after a lost answer is applied once (default: new key).
  const open = useCallback((input: { tableId: string; guests?: number | null; clientId?: string | null; note?: string | null; requestKey?: string }) =>
    run('open', input.tableId, async () => (await openMutation({ variables: { input: { ...input, requestKey: requestKeyFor(input) } } })).data?.openTableSession,
      { successMessage: 'Mesa abierta' }), [openMutation, run])

  const addItems = useCallback((input: Versioned & { items: Array<{ pId: string; quantity: number; extras?: Array<{ exPid: string; quantity: number }>; optionals?: unknown; comment?: string | null }>; requestKey?: string }) =>
    run('addItems', input.sessionId, async () => (await addMutation({ variables: { input: { ...input, requestKey: requestKeyFor(input) } } })).data?.addTableSessionItems,
      { sessionId: input.sessionId, successMessage: 'Pedido agregado' }), [addMutation, run])

  const voidItem = useCallback((input: Versioned & { itemId: string; reason: string }) =>
    run('voidItem', input.itemId, async () => (await voidMutation({ variables: { input: { ...input, requestKey: requestKey() } } })).data?.voidTableSessionItem,
      { sessionId: input.sessionId, successMessage: 'Producto anulado' }), [voidMutation, run])

  const update = useCallback((input: Versioned & { guests?: number | null; clientId?: string | null; note?: string | null }) =>
    run('update', input.sessionId, async () => (await updateMutation({ variables: { input: { ...input, requestKey: requestKey() } } })).data?.updateTableSession,
      { sessionId: input.sessionId }), [updateMutation, run])

  /**
   * Optimistic: only the status changes; Apollo rolls it back if the backend rejects it.
   * @param current
   * @param status
   * @param field
   * @returns Optimistic mutation response, or undefined.
   */
  const optimisticStatus = (current: TableSession | undefined, status: TableSession['status'], field: string) =>
    current
      ? { [field]: { __typename: 'TableSessionResult', success: true, message: '', code: null, session: { __typename: 'TableSession', ...current, status, version: current.version + 1 } } }
      : undefined

  const requestBill = useCallback((input: Versioned, current?: TableSession) =>
    run('requestBill', input.sessionId, async () => (await billMutation({
      variables: { input: { ...input, requestKey: requestKey() } },
      optimisticResponse: optimisticStatus(current, 'PAYMENT_PENDING', 'requestTableBill') as never
    })).data?.requestTableBill, { sessionId: input.sessionId, successMessage: 'Cuenta solicitada' }), [billMutation, run])

  const reopen = useCallback((input: Versioned, current?: TableSession) =>
    run('reopen', input.sessionId, async () => (await reopenMutation({
      variables: { input: { ...input, requestKey: requestKey() } },
      optimisticResponse: optimisticStatus(current, 'OPEN', 'reopenTableSession') as never
    })).data?.reopenTableSession, { sessionId: input.sessionId }), [reopenMutation, run])

  const transfer = useCallback((input: Versioned & { toTableId: string; fromTableId: string }) => {
    const { fromTableId, ...rest } = input

    return run('transfer', input.sessionId, async () => (await transferMutation({ variables: { input: { ...rest, requestKey: requestKey() } } })).data?.transferTableSession,
      { sessionId: input.sessionId, previousTableId: fromTableId, successMessage: 'Cuenta trasladada' })
  }, [transferMutation, run])

  /**
   * Unificar mesas: joins free tables and merges the tabs of occupied ones into this tab.
   * `expectedVersions` (sessionId → version, from the floor the user saw) rejects a tab that changed meanwhile.
   */
  const joinTables = useCallback((input: Versioned & { tableIds: string[]; expectedVersions?: Record<string, number> | null }) =>
    run('join', input.sessionId, async () => (await joinMutation({ variables: { input: { ...input, requestKey: requestKey() } } })).data?.joinTables,
      { sessionId: input.sessionId, successMessage: 'Mesas unificadas', refetchFloor: true }), [joinMutation, run])

  /** Frees a table joined to this tab (not its own table). */
  const unlinkTable = useCallback((input: Versioned & { tableId: string }) =>
    run('unlink', `${input.sessionId}:${input.tableId}`, async () => (await unlinkMutation({ variables: { input: { ...input, requestKey: requestKey() } } })).data?.unlinkTable,
      { sessionId: input.sessionId, successMessage: 'Mesa separada del grupo', refetchFloor: true }), [unlinkMutation, run])

  /** Separar: moves lines to another table's tab (a new one if that table is free). */
  const moveItems = useCallback((input: Versioned & { itemIds: string[]; toTableId: string }) =>
    run('moveItems', input.sessionId, async () => (await moveItemsMutation({ variables: { input: { ...input, requestKey: requestKey() } } })).data?.moveTableSessionItems,
      { sessionId: input.sessionId, successMessage: 'Productos movidos', refetchFloor: true }), [moveItemsMutation, run])

  /** Hands the tab to another employee (shift change). Server checks handler/read_all and membership. */
  const assign = useCallback((input: Versioned & { assignee: string }) =>
    run('assign', input.sessionId, async () => (await assignMutation({ variables: { input: { ...input, requestKey: requestKey() } } })).data?.assignTableSession,
      { sessionId: input.sessionId, successMessage: 'Cuenta asignada' }), [assignMutation, run])

  const cancel = useCallback((input: Versioned & { reason?: string | null }) =>
    run('cancel', input.sessionId, async () => (await cancelMutation({ variables: { input: { ...input, requestKey: requestKey() } } })).data?.cancelTableSession,
      { sessionId: input.sessionId, successMessage: 'Cuenta cancelada' }), [cancelMutation, run])

  const reprice = useCallback((input: Versioned) =>
    run('reprice', input.sessionId, async () => (await repriceMutation({ variables: { input: { ...input, requestKey: requestKey() } } })).data?.repriceTableSession,
      { sessionId: input.sessionId, successMessage: 'Precios actualizados' }), [repriceMutation, run])

  /** Thermal printing (pre-bill / kitchen order); does not change the tab. */
  const printDocument = useCallback(async (key: string, execute: () => Promise<{ success: boolean; message?: string | null } | undefined>): Promise<boolean> => {
    if (inflight.current.has(key)) return false
    inflight.current.add(key)
    setPending(state => ({ ...state, [key.split(':')[0]]: true }))
    try {
      const result = await execute()
      sendNotification?.({ title: 'Impresión', description: result?.message ?? 'Sin respuesta de la impresora', backgroundColor: result?.success === true ? 'success' : 'warning' })

      return result?.success === true
    } catch (error) {
      sendNotification?.({ title: 'Impresión', description: error instanceof Error ? error.message : 'No fue posible imprimir', backgroundColor: 'error' })

      return false
    } finally {
      inflight.current.delete(key)
      setPending(state => ({ ...state, [key.split(':')[0]]: false }))
    }
  }, [sendNotification])

  const printBill = useCallback((sessionId: string) =>
    printDocument(`printBill:${sessionId}`, async () => (await printBillMutation({ variables: { sessionId } })).data?.printTableBill), [printBillMutation, printDocument])

  const printOrder = useCallback((sessionId: string, orderNumber: number) =>
    printDocument(`printOrder:${sessionId}:${orderNumber}`, async () => (await printOrderMutation({ variables: { sessionId, orderNumber } })).data?.printTableOrder), [printOrderMutation, printDocument])

  return { open, addItems, voidItem, update, requestBill, reopen, transfer, assign, joinTables, unlinkTable, moveItems, cancel, reprice, printBill, printOrder, pending }
}

const MAX_SEEN = 500

const FLOOR_RELOAD_EVENTS = new Set(['TABLE_LINKED', 'TABLE_UNLINKED', 'TABLE_SESSIONS_MERGED', 'TABLE_ITEMS_MOVED'])

/**
 * Table-grouping events change several tables at once and their per-table copies share the
 * sessionId/version of the main event: they always reload the floor (never filtered by version).
 * @param eventType Realtime event type.
 * @returns true when the event must reload the whole floor.
 */
export const floorReloadEvent = (eventType: string): boolean => FLOOR_RELOAD_EVENTS.has(eventType)

/**
 * What the floor does with a realtime event (pure: testable without React). Group events reload
 * the floor BEFORE the per-session version filter (their per-table copies repeat the version);
 * stale versions are skipped; moves/handler changes and events without a tab reload the floor;
 * the rest reconcile only that tab. Records the newest version seen per tab in `versions`.
 * @param event Realtime event (READY is handled by the caller).
 * @param versions Last version applied per sessionId (mutated).
 * @returns 'reload' | 'skip' | 'reconcile'.
 */
export const activityAction = (
  event: Pick<TableActivityEvent, 'eventType' | 'sessionId' | 'version'>,
  versions: Map<string, number>
): 'reload' | 'skip' | 'reconcile' => {
  if (floorReloadEvent(event.eventType)) return 'reload'
  const { sessionId, version } = event
  if (sessionId && typeof version === 'number') {
    const known = versions.get(sessionId) ?? 0
    if (version <= known) return 'skip'
    versions.set(sessionId, version)
  }
  // A direct sale on a table (no tab) does not change the floor.
  if (event.eventType === 'TABLE_SALE_REGISTERED' && !sessionId) return 'skip'
  // Moves and handler changes alter what each employee may see on the floor: reload it.
  if (event.eventType === 'TABLE_SESSION_TRANSFERRED' || event.eventType === 'TABLE_SESSION_ASSIGNED' || !sessionId) return 'reload'

  return 'reconcile'
}

/**
 * Realtime table activity of the store. Mount ONCE per screen (it owns one socket subscription).
 * - READY (first message of every (re)connection) → one floor reload: recovers missed events.
 * - Duplicated events (same eventId) are ignored.
 * - Events older than the cached session version are ignored (out of order).
 * - A session event reloads only that session; transfers and sales reload the floor (debounced).
 * @param root0
 * @param root0.storeId
 * @param root0.skip
 * @param root0.onEvent
 * @returns Connection status (idle, connecting, live, reconnecting).
 */
export const useTableActivity = ({ storeId, skip = false, onEvent }: { storeId?: string | null; skip?: boolean; onEvent?: (event: TableActivityEvent) => void }) => {
  const client = useApolloClient()
  const seen = useRef<string[]>([])
  const versions = useRef(new Map<string, number>())
  const floorTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onEventRef = useRef(onEvent)
  onEventRef.current = onEvent

  const reloadFloor = useCallback(() => {
    if (floorTimer.current) clearTimeout(floorTimer.current)
    floorTimer.current = setTimeout(() => {
      floorTimer.current = null
      void client.refetchQueries({ include: [TABLE_FLOOR] })
    }, 150)
  }, [client])

  useEffect(() => () => { if (floorTimer.current) clearTimeout(floorTimer.current) }, [])

  const handle = useCallback(async (event: TableActivityEvent) => {
    if (seen.current.includes(event.eventId)) return
    seen.current.push(event.eventId)
    if (seen.current.length > MAX_SEEN) seen.current.splice(0, seen.current.length - MAX_SEEN)

    if (event.eventType === 'READY') { reloadFloor(); return }
    onEventRef.current?.(event)
    const action = activityAction(event, versions.current)
    if (action === 'reload') { reloadFloor(); return }
    if (action === 'skip' || !event.sessionId) return
    await reconcile(client, event.sessionId)
  }, [client, reloadFloor])

  const [status, setStatus] = useState<'idle' | 'connecting' | 'live' | 'reconnecting'>('idle')
  const handleRef = useRef(handle)
  handleRef.current = handle

  // Manual subscription with retry: a stream that ends (expired/rotated credentials,
  // server restart) reconnects with backoff; the READY of the new stream resyncs the floor.
  useEffect(() => {
    if (skip || !storeId) {
      setStatus('idle')
      return undefined
    }
    let disposed = false
    let attempt = 0
    let retry: ReturnType<typeof setTimeout> | null = null
    let current: { unsubscribe: () => void } | null = null
    const connect = (): void => {
      if (disposed) return
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting')
      current = client.subscribe<{ tableActivity: TableActivityEvent }>({ query: TABLE_ACTIVITY, variables: { storeId } }).subscribe({
        next: ({ data }) => {
          attempt = 0
          setStatus('live')
          const event = data?.tableActivity
          if (event && event.storeId === storeId) void handleRef.current(event)
        },
        error: (error: unknown) => {
          // No permission / wrong store: a retry cannot fix it.
          if (/FORBIDDEN|TENANT_ACCESS_DENIED|INVALID_TENANT/i.test(JSON.stringify(error ?? {}) + String((error as Error)?.message ?? ''))) {
            disposed = true
            setStatus('idle')
            return
          }
          schedule()
        },
        complete: () => schedule()
      })
    }
    const schedule = (): void => {
      if (disposed) return
      current = null
      setStatus('reconnecting')
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5))
      attempt += 1
      retry = setTimeout(connect, delay)
    }
    connect()

    return () => {
      disposed = true
      if (retry) clearTimeout(retry)
      current?.unsubscribe()
    }
  }, [client, storeId, skip])

  return useMemo(() => ({ status }), [status])
}
