import { gql } from '@apollo/client'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'

import { useOrderStatusTypes } from '../useOrderStatusTypes'

import { mapInboxSummary, type InboxSummary, type InboxSaleSnapshot } from './commercial'
import { createInboxDetailLoader } from './loadDetails'
import { readOrderOperatorSchema } from './operator-schema'
import { INBOX_COMMERCIAL_SUMMARY } from './queries'


import type {
  OrderStatusType
} from '../useOrderStatusTypes'
import type {
  ApolloClient,
  NormalizedCacheObject
} from '@apollo/client'
import type { SendNotificationFn } from 'typesdefs'

const MAX_RECENT_ORDERS = 100
const MAX_PROCESSED_EVENTS = 500
/** Recent orders survive reloads per store and browser (convenience; the server stays the source). */
const PERSISTED_ORDERS = 30
const PERSISTED_MAX_AGE_MS = 24 * 60 * 60 * 1000
const RECENT_ORDERS_STORAGE_PREFIX = 'pos.recentOrders.v1:'
const storageKey = (idStore: string): string => `${RECENT_ORDERS_STORAGE_PREFIX}${idStore}`

const GET_ORDER_ADMINISTRATIVE = gql`
  query GetOrderAdministrative($pCodeRef: String!) {
    getOneSalesStore(pCodeRef: $pCodeRef) {
      success
      data {
        idStore
        pCodeRef
        saleAttendant { employeeId name role }
        cashPaymentEvidence { id actorRole actorEmployeeId actorEmployeeName }
      }
    }
  }
`

const GET_ORDER_OPERATORS_WITH_NAME = gql`
  query GetOrderOperatorsWithName($pCodeRef: String!) {
    getOneSalesStore(pCodeRef: $pCodeRef) {
      success
      data {
        idStore
        pCodeRef
        cashPaymentEvidence { id actorRole actorEmployeeId actorEmployeeName }
      }
    }
  }
`

const GET_ORDER_OPERATORS = gql`
  query GetOrderOperators($pCodeRef: String!) {
    getOneSalesStore(pCodeRef: $pCodeRef) {
      success
      data {
        idStore
        pCodeRef
        cashPaymentEvidence { id actorRole actorEmployeeId }
      }
    }
  }
`

type OrderOperator = Pick<OrderPaymentContext, 'id' | 'actorRole' | 'actorEmployeeId' | 'actorEmployeeName'>
type OrderAdministrative = {
  operators: readonly OrderOperator[]
  attendant: { employeeId?: string | null, name?: string | null, role?: 'EMPLOYEE' | 'SUPERADMIN' | null } | null
}
const operatorQueries = {
  administrative: GET_ORDER_ADMINISTRATIVE,
  named: GET_ORDER_OPERATORS_WITH_NAME,
  legacy: GET_ORDER_OPERATORS
}

/**
 * Drops every store's persisted recent orders from this browser (logout: the next user must not inherit them).
 * @returns true when storage was reachable and cleared.
 */
export const clearRecentOrdersStorage = (): boolean => {
  if (typeof window === 'undefined') return false
  try {
    const keys: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (key?.startsWith(RECENT_ORDERS_STORAGE_PREFIX)) keys.push(key)
    }
    keys.forEach(key => window.localStorage.removeItem(key))
    return true
  } catch {
    return false
  }
}

/**
 * Last orders seen in this browser for a store, newer than 24 h.
 * @param idStore - Store whose orders to read.
 * @returns Persisted orders, or [] when storage is unavailable.
 */
const readPersistedOrders = (idStore: string): StoreOrder[] => {
  if (idStore === '' || typeof window === 'undefined') return []
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey(idStore)) ?? '[]') as StoreOrder[]
    const cutoff = Date.now() - PERSISTED_MAX_AGE_MS
    return Array.isArray(parsed)
      ? parsed.filter(order => order?.idStore === idStore && typeof order.pCodeRef === 'string' && Date.parse(order.receivedAt) >= cutoff)
        .map(withoutOperatorProfile)
      : []
  } catch {
    return []
  }
}

/**
 * Quita los datos del operador de la evidencia de pago.
 * @param order Pedido recibido.
 * @returns Pedido sin esos datos.
 */
function withoutOperatorProfile (order: StoreOrder): StoreOrder {
  if (!Array.isArray(order.cashPaymentEvidence)) return order
  return {
    ...order,
    cashPaymentEvidence: order.cashPaymentEvidence.map(payment => {
      const evidence = { ...payment }
      delete evidence.actorEmployeeId
      delete evidence.actorEmployeeName
      delete evidence.actorRole
      return evidence
    })
  }
}

const writePersistedOrders = (idStore: string, orders: StoreOrder[]): void => {
  if (idStore === '' || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(storageKey(idStore), JSON.stringify(orders.slice(0, PERSISTED_ORDERS).map(withoutOperatorProfile)))
  } catch { /* private mode or full storage: keep working in memory */ }
}

/**
 * Lightweight query used to hydrate incoming events.
 * Fetches order status and payment attribution without product lines.
 */
const GET_REALTIME_ORDER = gql`
  query GetRealtimeOrder($pCodeRef: String!) {
    getOneSalesStore(pCodeRef: $pCodeRef) {
      success
      message
      data {
        ...InboxCommercialSummary
        id
        idStore
        pCodeRef
        createdAt
        updatedAt
        pSState
        channel
        cashPaymentEvidence {
          id sessionId registerId registerName sessionOpenedAt actorId actorName
          direction status methodNameSnapshot amountAppliedMinor
        }
        statusOrder {
          idStatus
          name
          description
          priority
          state
          backgroundColor
          color
          createdAt
          updatedAt
          __typename
        }
      }
    }
  }
  ${INBOX_COMMERCIAL_SUMMARY}
`

export interface OrderEvent {
  id: string
  idStore: string
  pCodeRef: string
}

export type OrderSyncState =
  | 'loading'
  | 'synced'
  | 'error'

export interface OrderPaymentContext {
  id: string
  sessionId: string
  registerId?: string | null
  registerName?: string | null
  sessionOpenedAt?: string | null
  actorId?: string | null
  actorName?: string | null
  actorRole?: 'EMPLOYEE' | 'SUPERADMIN' | null
  actorEmployeeId?: string | null
  actorEmployeeName?: string | null
  direction: string
  status: string
  methodNameSnapshot: string
  amountAppliedMinor: string
}

export interface StoreOrder extends OrderEvent {
  commercial?: InboxSummary
  cashPaymentEvidence?: OrderPaymentContext[] | null
  createdAt?: string
  updatedAt?: string
  pDatCre?: string
  receivedAt: string
  pSState?: string | number
  channel?: number
  status?: string
  statusOrder?: OrderStatusType | null
  syncState: OrderSyncState
  view?: boolean
}

interface OrderDetailResponse {
  getOneSalesStore: {
    success: boolean
    message?: string
    data?: (Partial<StoreOrder> & InboxSaleSnapshot) | null
  }
}

interface OrderDetailVariables {
  pCodeRef: string
}

interface UseManageNewOrderProps {
  client: ApolloClient<NormalizedCacheObject>
  idStore?: string
  setIsOpenOrder?: (value: boolean) => void
  setCountOrders?: (value: number) => void
  sendNotification?: SendNotificationFn
  playNotificationSound?: () => void
}

interface RecentOrdersState {
  idStore: string
  orders: StoreOrder[]
}

interface StoreScope {
  active: boolean
  generation: number
  processed: Set<string>
  pending: Map<string, Promise<void>>
  refresh?: Promise<void>
}

/**
 *
 * @param value
 * @returns The normalized uppercase status.
 */
function normalizeStatus(value?: string): string {
  return String(value ?? '').trim().toUpperCase()
}

/**
 *
 * @param order
 * @returns The stable store and sale reference key.
 */
function getOrderKey(order: OrderEvent): string {
  return `${order.idStore}:${order.pCodeRef}`
}

/**
 *
 * @param order
 * @returns The received timestamp in milliseconds, or zero when invalid.
 */
function getOrderTime(order: StoreOrder): number {
  const time = Date.parse(order.receivedAt)

  return Number.isFinite(time) ? time : 0
}

export const useManageNewOrder = ({
  client,
  idStore = '',
  setIsOpenOrder,
  setCountOrders,
  sendNotification,
  playNotificationSound
}: UseManageNewOrderProps) => {
  const loadOrderDetails = useMemo(() => createInboxDetailLoader(client, idStore), [client, idStore])
  const loadOrderAdministrative = useCallback(async (reference: string): Promise<OrderAdministrative> => {
    const empty = { operators: [], attendant: null }
    if (idStore === '') return empty
    const data = await readOrderOperatorSchema(schema => client.query<{
      getOneSalesStore?: {
        success: boolean
        data?: {
          idStore: string
          pCodeRef: string
          cashPaymentEvidence?: OrderOperator[] | null
          saleAttendant?: OrderAdministrative['attendant']
        } | null
      } | null
    }>({
      query: operatorQueries[schema],
      variables: { pCodeRef: reference },
      fetchPolicy: 'no-cache',
      errorPolicy: 'all',
      context: { queryDeduplication: false }
    }))
    const result = data?.getOneSalesStore
    const sale = result?.data
    if (result?.success !== true || sale?.idStore !== idStore || sale.pCodeRef !== reference) return empty
    return { operators: sale.cashPaymentEvidence ?? [], attendant: sale.saleAttendant ?? null }
  }, [client, idStore])
  const loadOrderOperators = useCallback(async (reference: string): Promise<readonly OrderOperator[]> =>
    (await loadOrderAdministrative(reference)).operators, [loadOrderAdministrative])

  const {
    data: statusTypes,
    loading: loadingStatusTypes,
    error: statusTypesError,
    refetch: refetchStatusTypes
  } = useOrderStatusTypes()

  const [recentState, setRecentState] =
    useState<RecentOrdersState>(() => ({
      idStore,
      orders: readPersistedOrders(idStore)
    }))

  // Each store owns its own event processing scope.
  const scope = useMemo<StoreScope>(() => ({
    active: true,
    generation: 0,
    processed: new Set(),
    pending: new Map()
  }), [idStore, client])

  const ordersRef = useRef<StoreOrder[]>([])

  useEffect(() => {
    scope.active = true

    return () => {
      scope.active = false
      scope.generation += 1
      scope.processed.clear()
      scope.pending.clear()
    }
  }, [scope])

  useEffect(() => {
    setRecentState(previous => {
      if (previous.idStore === idStore) {
        return previous
      }

      return {
        idStore,
        orders: readPersistedOrders(idStore)
      }
    })
  }, [idStore])

  // Keep the recent list across reloads (per store).
  useEffect(() => {
    if (recentState.idStore === idStore) writePersistedOrders(idStore, recentState.orders)
  }, [recentState, idStore])

  // --------------------------------------------------
  // Dynamic status catalog.
  // --------------------------------------------------

  const statusCatalog = useMemo(() => {
    const byId = new Map<string, OrderStatusType>()
    const byName = new Map<string, OrderStatusType>()

    for (const status of statusTypes ?? []) {
      byId.set(status.idStatus, status)

      byName.set(
        normalizeStatus(status.name),
        status
      )
    }

    return { byId, byName }
  }, [statusTypes])

  // --------------------------------------------------
  // Resolve official metadata from the backend.
  // --------------------------------------------------

  const orders = useMemo(() => {
    if (recentState.idStore !== idStore) {
      return []
    }

    return recentState.orders
      .map(order => {
        const currentStatus = order.statusOrder

        const resolvedStatus =
          (
            currentStatus?.idStatus
              ? statusCatalog.byId.get(
                  currentStatus.idStatus
                )
              : undefined
          ) ??
          statusCatalog.byName.get(
            normalizeStatus(
              currentStatus?.name ?? order.status
            )
          ) ??
          currentStatus ??
          null

        return {
          ...order,
          pDatCre:
            order.createdAt ??
            order.receivedAt,

          status: resolvedStatus?.name,

          statusOrder: resolvedStatus
        }
      })
      .sort(
        (a, b) => getOrderTime(b) - getOrderTime(a)
      )
  }, [
    recentState,
    idStore,
    statusCatalog
  ])

  useEffect(() => {
    ordersRef.current = orders
    setCountOrders?.(orders.length)
  }, [orders, setCountOrders])

  // --------------------------------------------------
  // Update a single order without replacing the inbox.
  // --------------------------------------------------

  const updateOrder = useCallback((
    pCodeRef: string,
    patch: Partial<StoreOrder>
  ) => {
    setRecentState(previous => {
      if (previous.idStore !== idStore) {
        return previous
      }

      const index = previous.orders.findIndex(order => order.pCodeRef === pCodeRef)
      if (index === -1) return previous
      const order = previous.orders[index]
      const keys = Object.keys(patch) as Array<keyof StoreOrder>
      if (keys.every(key => Object.is(order[key], patch[key]))) return previous

      const orders = [...previous.orders]
      orders[index] = { ...order, ...patch }
      return { ...previous, orders }
    })
  }, [idStore])

  // --------------------------------------------------
  // Hydrate one order using Apollo.
  // --------------------------------------------------

  const hydrateOrder = useCallback((
    event: OrderEvent
  ): Promise<void> => {
    if (
      !scope.active ||
      event.idStore !== idStore
    ) {
      return Promise.resolve()
    }

    const key = getOrderKey(event)

    const existing = scope.pending.get(key)

    if (existing) return existing

    const generation = scope.generation

    const isCurrent = () =>
      scope.active &&
      scope.generation === generation

    updateOrder(event.pCodeRef, {
      syncState: 'loading'
    })

    const request = Promise.resolve()
      .then(async () => {
        if (!isCurrent()) return

        const response = await client.query<
          OrderDetailResponse,
          OrderDetailVariables
        >({
          query: GET_REALTIME_ORDER,

          variables: {
            pCodeRef: event.pCodeRef
          },

          fetchPolicy: 'network-only',
          errorPolicy: 'none'
        })

        if (!isCurrent()) return

        const result =
          response.data?.getOneSalesStore

        const detail = result?.data

        if (!result?.success || !detail) {
          throw new Error(
            result?.message ??
            'No se encontró la orden'
          )
        }

        if (
          detail.idStore !== idStore ||
          detail.pCodeRef !== event.pCodeRef
        ) {
          throw new Error(
            'La orden no coincide con el evento'
          )
        }

        updateOrder(event.pCodeRef, {
          ...detail,
          commercial: mapInboxSummary(detail),

          // Preserve the realtime identity.
          id: event.id,
          idStore: event.idStore,
          pCodeRef: event.pCodeRef,

          syncState: 'synced'
        })
      })
      .catch(error => {
        if (!isCurrent()) return

        updateOrder(event.pCodeRef, {
          syncState: 'error'
        })

        console.error(
          '[ManageNewOrder] Synchronization failed',
          error
        )
      })
      .finally(() => {
        if (scope.pending.get(key) === request) {
          scope.pending.delete(key)
        }
      })

    scope.pending.set(key, request)

    return request
  }, [
    client,
    scope,
    idStore,
    updateOrder
  ])

  // --------------------------------------------------
  // Incoming WebSocket event.
  // --------------------------------------------------

  const handleNewOrder = useCallback((
    event: OrderEvent
  ): void => {
    if (
      !scope.active ||
      !idStore ||
      !event?.pCodeRef ||
      event.idStore !== idStore
    ) {
      return
    }

    const key = getOrderKey(event)

    if (scope.processed.has(key)) return

    scope.processed.add(key)

    if (
      scope.processed.size >
      MAX_PROCESSED_EVENTS
    ) {
      const oldest =
        scope.processed.values().next().value

      if (oldest !== undefined) {
        scope.processed.delete(oldest)
      }
    }

    const timestamp = new Date().toISOString()

    const incomingOrder: StoreOrder = {
      ...event,
      receivedAt: timestamp,
      pDatCre: timestamp,
      statusOrder: null,
      syncState: 'loading',
      view: true
    }

    setRecentState(previous => {
      const current =
        previous.idStore === idStore
          ? previous.orders
          : []

      return {
        idStore,
        orders: [
          incomingOrder,
          ...current.filter(order =>
            order.pCodeRef !== event.pCodeRef
          )
        ].slice(0, MAX_RECENT_ORDERS)
      }
    })

    // Open immediately, without waiting for HTTP.
    setIsOpenOrder?.(true)

    void hydrateOrder(event)

    sendNotification?.({
      title: 'Nueva orden',
      description: `Pedido #${event.pCodeRef}`,
      backgroundColor: 'success'
    })

    try {
      playNotificationSound?.()
    } catch (error) {
      console.warn(
        '[ManageNewOrder] Sound failed',
        error
      )
    }
  }, [
    scope,
    idStore,
    setIsOpenOrder,
    hydrateOrder,
    sendNotification,
    playNotificationSound
  ])

  // --------------------------------------------------
  // Manual synchronization.
  // --------------------------------------------------

  const refreshOrders = useCallback((): Promise<void> => {
    if (!scope.active || !idStore) return Promise.resolve()
    if (scope.refresh) return scope.refresh

    const current = ordersRef.current.filter(
      order => order.idStore === idStore
    )
    const alreadyPending = new Map(scope.pending)

    const request = Promise.resolve().then(async () => {
      if (!scope.active) return
      await Promise.allSettled([
        refetchStatusTypes(),

        // Refresh known orders in small batches.
        (async () => {
          const batchSize = 4

          for (
            let index = 0;
            index < current.length;
            index += batchSize
          ) {
            if (!scope.active) break

            await Promise.allSettled(
              current
                .slice(index, index + batchSize)
                .map(order => alreadyPending.get(getOrderKey(order)) ?? hydrateOrder(order))
            )
          }
        })()
      ])
    }).finally(() => {
      if (scope.refresh === request) scope.refresh = undefined
    })
    scope.refresh = request
    return request
  }, [
    idStore,
    scope,
    hydrateOrder,
    refetchStatusTypes
  ])

  // Restored orders: never re-announce them, and refresh the newest ones once per store.
  const restoredFor = useRef<string | null>(null)
  useEffect(() => {
    if (idStore === '' || restoredFor.current === idStore || recentState.idStore !== idStore) return
    restoredFor.current = idStore
    const restored = recentState.orders
    for (const order of restored) scope.processed.add(getOrderKey(order))
    void Promise.allSettled(restored.slice(0, 10).map(hydrateOrder))
  }, [idStore, recentState, scope, hydrateOrder])

  const retryOrder = useCallback((
    pCodeRef: string
  ) => {
    const order = ordersRef.current.find(item =>
      item.idStore === idStore &&
      item.pCodeRef === pCodeRef
    )

    if (!order) return Promise.resolve()

    return hydrateOrder(order)
  }, [idStore, hydrateOrder])

  return [
    orders,
    {
      handleNewOrder,
      loadOrderDetails,
      loadOrderOperators,
      loadOrderAdministrative,
      refreshOrders,
      retryOrder,
      statusTypes,
      loadingStatusTypes,
      statusTypesError
    }
  ] as const
}

export { mapProductLines, defaultTaxLabel, defaultResolveImage } from './productLine'
export type { SaleProductLine, SoldCartSnapshot } from './productLine'
