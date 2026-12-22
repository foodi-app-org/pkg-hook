import { useApolloClient, useMutation, useQuery } from '@apollo/client'
import { formatMinor, productMinor } from 'exact-cart-totals'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { createPendingOrderKey, NEW_ORDER_VERSION } from './helpers/pending-link.utils'
import {
  clearPendingOrdersStorage,
  DEFAULT_PENDING_ORDERS_STORAGE_KEY,
  readPendingOrders
} from './helpers/pending-orders.storage'
import {
  CLAIM_PENDING_SALE,
  DELETE_PENDING_SALE,
  GET_PENDING_SALES,
  PENDING_SALES_ACTIVITY,
  SAVE_PENDING_SALE,
  SET_PENDING_SALE_REFERENCE,
  SET_PENDING_SALE_STATUS
} from './pending-sales.queries'

import type {
  CreatePendingOrderParams,
  PendingOrder,
  PendingOrderChanges,
  PendingOrderStatus,
  UsePendingOrdersOptions
} from './types/pending-orders.types'

const ACTIVE_STATUSES: PendingOrderStatus[] = ['PENDING', 'IN_PROGRESS']
/** Respaldo por si el socket se cae: el tiempo real llega por la suscripción. */
const DEFAULT_POLL_MS = 60_000

/** Fila tal como la devuelve `pendingSales`. */
interface PendingSaleRow {
  id: string
  ticket: string
  status: string
  reference?: string | null
  customerName?: string | null
  customerPhone?: string | null
  customerDocument?: string | null
  total: string
  snapshot: string
  version: number
  claimedBy?: string | null
  lockedByOther?: boolean
  createdAt: string
  updatedAt: string
}

interface MutationResult {
  success: boolean
  message: string
  code?: string | null
  pendingSale?: PendingSaleRow | null
}

/** Carrito guardado: lo mismo que el POS necesita para restaurar la venta. */
type Snapshot = Pick<PendingOrder, 'products' | 'values' | 'discountType' | 'discountPercent' | 'discountAmount' | 'customer'> & {
  /** Impuesto que se suma a los productos: con él el servidor comprueba el total de la orden. */
  taxAdded?: string
}

const toMoney = (value: unknown): number => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
}

const parseSnapshot = (raw: string): Snapshot | null => {
  try {
    const parsed = JSON.parse(raw) as Partial<Snapshot>
    if (!Array.isArray(parsed?.products) || parsed.products.length === 0) return null
    return {
      products: parsed.products,
      values: {
        change: String(parsed.values?.change ?? ''),
        cliId: String(parsed.values?.cliId ?? ''),
        comment: String(parsed.values?.comment ?? ''),
        tableId: String(parsed.values?.tableId ?? ''),
        valueDelivery: String(parsed.values?.valueDelivery ?? ''),
        ...(parsed.values ?? {})
      },
      discountType: parsed.discountType ?? null,
      discountPercent: toMoney(parsed.discountPercent),
      discountAmount: toMoney(parsed.discountAmount),
      customer: parsed.customer ?? null
    }
  } catch {
    return null
  }
}

/**
 * Convierte la fila del servidor al modelo que ya usan useSales y la UI.
 * @param row Fila de `pendingSales`.
 * @returns Orden, o null si el carrito guardado no es válido.
 */
const fromServer = (row: PendingSaleRow): PendingOrder | null => {
  const snapshot = parseSnapshot(row.snapshot)
  if (!snapshot) return null
  return {
    id: row.id,
    ticket: row.ticket,
    status: row.status as PendingOrderStatus,
    ...snapshot,
    reference: row.reference ?? '',
    total: toMoney(row.total),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    syncStatus: 'SYNCED',
    version: row.version,
    lockedByOther: Boolean(row.lockedByOther)
  }
}

/**
 * Entrada de `savePendingSale` a partir de un pedido.
 * @param order Pedido con su carrito.
 * @returns Variables de la mutación.
 */
const toInput = (order: Pick<PendingOrder, 'id' | 'ticket' | 'reference' | 'total'> & Snapshot & { version?: number | null }) => {
  const snapshot: Snapshot = {
    products: order.products,
    values: order.values,
    discountType: order.discountType ?? null,
    discountPercent: toMoney(order.discountPercent),
    discountAmount: toMoney(order.discountAmount),
    customer: order.customer ?? null,
    ...(order.taxAdded === undefined ? {} : { taxAdded: order.taxAdded })
  }
  return {
    id: order.id,
    ticket: order.ticket,
    reference: order.reference?.trim() || null,
    customerName: order.customer?.name ?? null,
    customerPhone: order.customer?.phone ?? null,
    customerDocument: order.customer?.document ?? null,
    itemsSummary: order.products.map(product => product?.pName ?? '').filter(Boolean).join(', ').slice(0, 500),
    itemCount: order.products.length,
    // R9.09 (MON-3): decimal canónico con el motor (HALF_UP al centavo), no toFixed.
    total: formatMinor(productMinor(toMoney(order.total), 1, 'half-up', 'pendingOrder.total')),
    snapshot: JSON.stringify(snapshot),
    // Concurrencia optimista: si otro dispositivo la cambió, el servidor responde CONFLICT.
    ...(typeof order.version === 'number' ? { expectedVersion: order.version } : {})
  }
}

type CacheLike = {
  identify: (object: Record<string, unknown>) => string | undefined
  evict: (options: { id?: string }) => boolean
  gc: () => string[]
  modify: (options: { fields: Record<string, (existing: unknown, details: { readField: (field: string, from: unknown) => unknown, toReference: (object: Record<string, unknown>) => unknown }) => unknown> }) => boolean
}

/**
 * Agrega una orden nueva a las listas en caché (sin refetch ni parpadeo).
 * @param cache
 * @param row
 */
const addToCachedLists = (cache: CacheLike, row: PendingSaleRow): void => {
  cache.modify({
    fields: {
      pendingSales: (existing, { readField, toReference }) => {
        const list = Array.isArray(existing) ? existing : []
        if (list.some(item => readField('id', item) === row.id)) return list
        return [...list, toReference({ __typename: 'PendingSale', id: row.id })]
      }
    }
  })
}

/**
 * Quita una orden de la caché: las listas descartan la referencia colgante.
 * @param cache
 * @param id
 */
const evictFromCache = (cache: CacheLike, id: string): void => {
  cache.evict({ id: cache.identify({ __typename: 'PendingSale', id }) })
  cache.gc()
}

/**
 * Lista de espera del POS guardada en la base de datos del comercio.
 *
 * - Fuente de verdad: el servidor (`pendingSales`). Tiempo real por la
 *   suscripción `pendingSalesActivity`; `pollInterval` es solo respaldo.
 * - Guardar aparta el stock en el servidor; si no alcanza, avisa y el
 *   carrito se conserva.
 * - Retomar es atómico en el servidor: si otro cajero la tomó, se informa.
 * - Las órdenes antiguas guardadas en la cookie se suben una vez (upsert por
 *   id, sin duplicar) y luego se borra la cookie.
 * - Al cobrar, la venta marca la orden COMPLETED en su propia transacción.
 * @param options Opciones del hook.
 * @param options.onError Mensaje para el cajero cuando algo falla.
 * @param options.storeId Comercio de la sesión (habilita el tiempo real).
 * @param options.storageKey Cookie heredada a migrar.
 * @param options.pollInterval Refresco de respaldo (ms).
 * @returns Estado y acciones de la lista de espera.
 */
export const usePendingOrders = ({
  onError,
  storeId,
  storageKey = DEFAULT_PENDING_ORDERS_STORAGE_KEY,
  pollInterval = DEFAULT_POLL_MS
}: UsePendingOrdersOptions = {}) => {
  const client = useApolloClient()
  const { data, error, refetch } = useQuery<{ pendingSales: PendingSaleRow[] }>(GET_PENDING_SALES, {
    variables: { statuses: ACTIVE_STATUSES },
    fetchPolicy: 'cache-and-network',
    nextFetchPolicy: 'cache-first',
    pollInterval
  })
  const [saveMutation] = useMutation(SAVE_PENDING_SALE)
  const [claimMutation] = useMutation(CLAIM_PENDING_SALE)
  const [statusMutation] = useMutation(SET_PENDING_SALE_STATUS)
  const [referenceMutation] = useMutation(SET_PENDING_SALE_REFERENCE)
  const [deleteMutation] = useMutation(DELETE_PENDING_SALE)
  const [busy, setBusy] = useState(false)

  // Solo las activas: una orden cancelada o cobrada sale de la lista al instante.
  const pendingOrders = useMemo(
    () => (data?.pendingSales ?? [])
      .filter(row => ACTIVE_STATUSES.includes(row.status as PendingOrderStatus))
      .map(fromServer)
      .filter((order): order is PendingOrder => order !== null),
    [data]
  )
  const rowsRef = useRef<PendingSaleRow[]>([])
  rowsRef.current = data?.pendingSales ?? []
  /** Órdenes que este dispositivo acaba de cambiar: su eco en tiempo real no necesita refetch. */
  const localWritesRef = useRef(new Map<string, number>())
  const ordersRef = useRef<PendingOrder[]>(pendingOrders)
  ordersRef.current = pendingOrders

  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

  // Tiempo real: cualquier cambio confirmado en otro dispositivo (guardar,
  // retomar, cancelar, cobrar) refresca la lista. Reconecta con backoff y el
  // READY de cada (re)conexión resincroniza.
  const [realtime, setRealtime] = useState<'idle' | 'connecting' | 'live' | 'reconnecting'>('idle')
  const refetchRef = useRef(refetch)
  refetchRef.current = refetch
  useEffect(() => {
    if (!storeId) {
      setRealtime('idle')
      return undefined
    }
    let disposed = false
    let attempt = 0
    let retry: ReturnType<typeof setTimeout> | null = null
    let pending: ReturnType<typeof setTimeout> | null = null
    let current: { unsubscribe: () => void } | null = null
    const reload = (): void => {
      // Agrupa ráfagas de eventos en un solo refresco.
      if (pending) clearTimeout(pending)
      pending = setTimeout(() => { void refetchRef.current().catch(() => undefined) }, 150)
    }
    const schedule = (): void => {
      if (disposed) return
      current = null
      setRealtime('reconnecting')
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5))
      attempt += 1
      retry = setTimeout(connect, delay)
    }
    /**
     *
     */
    function connect (): void {
      if (disposed) return
      setRealtime(attempt === 0 ? 'connecting' : 'reconnecting')
      current = client.subscribe<{ pendingSalesActivity: { storeId: string } }>({
        query: PENDING_SALES_ACTIVITY,
        variables: { storeId }
      }).subscribe({
        next: ({ data }) => {
          attempt = 0
          setRealtime('live')
          const event = data?.pendingSalesActivity as { storeId?: string, eventType?: string, pendingSaleId?: string | null } | undefined
          if (event?.storeId !== storeId) return
          // El eco de un cambio propio ya está en la caché; READY y cambios ajenos sí recargan.
          const echoedAt = event.pendingSaleId ? localWritesRef.current.get(event.pendingSaleId) : undefined
          if (event.eventType !== 'READY' && echoedAt !== undefined && Date.now() - echoedAt < 5000) return
          reload()
        },
        error: (error: unknown) => {
          // Sin permiso o tienda inválida: reintentar no lo arregla.
          if (/FORBIDDEN|TENANT_ACCESS_DENIED|INVALID_TENANT/i.test(JSON.stringify(error ?? {}) + String((error as Error)?.message ?? ''))) {
            disposed = true
            setRealtime('idle')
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
      if (pending) clearTimeout(pending)
      current?.unsubscribe()
    }
  }, [client, storeId])

  /**
   * Ejecuta una mutación e informa errores al cajero. La caché normalizada se
   * actualiza con la respuesta (y `update` para altas/bajas): sin refetch.
   */
  const run = useCallback(async (
    mutate: (options: Record<string, unknown>) => Promise<{ data?: Record<string, MutationResult> | null }>,
    field: string,
    variables: Record<string, unknown>,
    options: { update?: (cache: CacheLike, result: MutationResult) => void, optimisticResponse?: Record<string, unknown>, touches?: string, onRejected?: () => void } = {}
  ): Promise<MutationResult | null> => {
    setBusy(true)
    if (options.touches) localWritesRef.current.set(options.touches, Date.now())
    try {
      const response = await mutate({
        variables,
        ...(options.optimisticResponse ? { optimisticResponse: options.optimisticResponse } : {}),
        update: (cache: CacheLike, { data: payload }: { data?: Record<string, MutationResult> | null }) => {
          const result = payload?.[field]
          if (result?.success && options.update) options.update(cache, result)
        }
      })
      const result = response.data?.[field] ?? null
      if (!result?.success) {
        if (result) options.onRejected?.()
        onErrorRef.current?.(result?.message ?? 'No fue posible actualizar la lista de espera.')
        // CONFLICT / LOCKED: la versión en pantalla quedó vieja; se resincroniza.
        if (result?.code === 'CONFLICT' || result?.code === 'LOCKED' || result?.code === 'CLOSED') {
          void refetch().catch(() => undefined)
        }
        return null
      }
      return result
    } catch {
      onErrorRef.current?.('No hay conexión con el servidor. Intenta de nuevo.')
      return null
    } finally {
      setBusy(false)
    }
  }, [refetch])

  // Migración única de las órdenes que quedaron en la cookie del dispositivo.
  const migratedRef = useRef(false)
  useEffect(() => {
    if (migratedRef.current || !data) return
    migratedRef.current = true
    const legacy = readPendingOrders(storageKey).filter(order => ACTIVE_STATUSES.includes(order.status))
    if (legacy.length === 0) {
      clearPendingOrdersStorage(storageKey)
      return
    }
    void (async () => {
      let allSaved = true
      for (const order of legacy) {
        const saved = await run(saveMutation as never, 'savePendingSale', { input: toInput(order) })
        if (!saved) allSaved = false
      }
      // Si algo falló, la cookie se conserva y se reintenta en la próxima carga.
      if (allSaved) clearPendingOrdersStorage(storageKey)
    })()
  }, [data, run, saveMutation, storageKey])

  /**
   * Guarda una orden nueva. Si la respuesta se pierde, la orden pudo quedar guardada: reintentar con la misma
   * `key` la actualiza con el carrito de ahora en lugar de crear otra.
   * @param params Carrito y datos de la orden.
   * @param key Id y ticket de la orden.
   * @param onRejected El servidor respondió que no la guardó (no se llama si no hubo respuesta).
   * @returns Orden guardada o null.
   */
  const savePendingOrder = useCallback(async (params: CreatePendingOrderParams, key: { id: string, ticket: string } = createPendingOrderKey(), onRejected?: () => void): Promise<PendingOrder | null> => {
    if (!Array.isArray(params?.products) || params.products.length === 0) {
      onErrorRef.current?.('No puedes enviar una venta vacía a la lista de espera.')
      return null
    }
    const input = toInput({ ...params, ...key, version: NEW_ORDER_VERSION, discountPercent: params.discountPercent ?? 0, discountAmount: params.discountAmount ?? 0 })
    const result = await run(saveMutation as never, 'savePendingSale', { input }, {
      touches: input.id,
      onRejected,
      update: (cache, saved) => { if (saved.pendingSale) addToCachedLists(cache, saved.pendingSale) }
    })
    return result?.pendingSale ? fromServer(result.pendingSale) : null
  }, [run, saveMutation])

  const resumePendingOrder = useCallback(async (orderId: string): Promise<PendingOrder | null> => {
    const result = await run(claimMutation as never, 'claimPendingSale', { id: orderId }, { touches: orderId })
    return result?.pendingSale ? fromServer(result.pendingSale) : null
  }, [claimMutation, run])

  const updatePendingStatus = useCallback(async (orderId: string, status: PendingOrderStatus): Promise<PendingOrder | null> => {
    if (status === 'IN_PROGRESS') return resumePendingOrder(orderId)
    if (status === 'COMPLETED') {
      // La venta ya la cerró en su transacción: sale de la lista sin refetch.
      evictFromCache(client.cache as unknown as CacheLike, orderId)
      return null
    }
    const result = await run(statusMutation as never, 'setPendingSaleStatus', { id: orderId, status }, {
      touches: orderId,
      update: status === 'CANCELLED' ? cache => { evictFromCache(cache, orderId) } : undefined
    })
    return result?.pendingSale ? fromServer(result.pendingSale) : null
  }, [client, resumePendingOrder, run, statusMutation])

  /**
   * Cambia la referencia o vuelve a guardar el carrito completo (devolver a
   * la espera una orden retomada).
   */
  const updatePendingOrder = useCallback(async (orderId: string, changes: PendingOrderChanges): Promise<PendingOrder | null> => {
    const keys = Object.keys(changes ?? {})
    if (keys.length === 1 && keys[0] === 'reference') {
      // Reversible y sin efectos en stock: respuesta optimista (Apollo revierte si falla).
      const row = rowsRef.current.find(item => item.id === orderId)
      const reference = changes.reference?.trim() || null
      const result = await run(referenceMutation as never, 'setPendingSaleReference', { id: orderId, reference, ...(row ? { expectedVersion: row.version } : {}) }, {
        touches: orderId,
        ...(row
          ? {
              optimisticResponse: {
                setPendingSaleReference: {
                  __typename: 'PendingSaleResult',
                  success: true,
                  message: '',
                  code: null,
                  pendingSale: { __typename: 'PendingSale', ...row, reference }
                }
              }
            }
          : {})
      })
      return result?.pendingSale ? fromServer(result.pendingSale) : null
    }
    if (keys.length === 1 && keys[0] === 'status' && changes.status) {
      return updatePendingStatus(orderId, changes.status)
    }
    const existing = ordersRef.current.find(order => order.id === orderId)
    if (!existing) {
      onErrorRef.current?.('La orden en espera no existe.')
      return null
    }
    const merged = { ...existing, ...changes, id: existing.id, ticket: existing.ticket, version: changes.version ?? existing.version }
    const result = await run(saveMutation as never, 'savePendingSale', { input: toInput(merged) }, { touches: orderId })
    return result?.pendingSale ? fromServer(result.pendingSale) : null
  }, [referenceMutation, run, saveMutation, updatePendingStatus])

  const removePendingOrder = useCallback(async (orderId: string): Promise<boolean> => {
    return (await run(deleteMutation as never, 'deletePendingSale', { id: orderId }, {
      touches: orderId,
      update: cache => { evictFromCache(cache, orderId) }
    })) !== null
  }, [deleteMutation, run])

  /** Ya no hay órdenes "locales" que borrar en bloque: se gestionan una a una. */
  const clearPendingOrders = useCallback(async (): Promise<boolean> => false, [])
  const persistPendingOrder = useCallback(async (): Promise<boolean> => true, [])

  const activePendingOrders = useMemo(
    () => pendingOrders.filter(order => ACTIVE_STATUSES.includes(order.status)),
    [pendingOrders]
  )

  const pendingOrdersCount = useMemo(
    () => pendingOrders.filter(order => order.status === 'PENDING').length,
    [pendingOrders]
  )

  const searchPendingOrders = useCallback((query: string): PendingOrder[] => {
    const normalized = query.trim().toLocaleLowerCase()
    if (!normalized) return activePendingOrders
    return activePendingOrders.filter(order =>
      [
        order.ticket,
        order.reference,
        order.customer?.name,
        order.customer?.document,
        order.customer?.phone,
        ...order.products.map(product => product?.pName)
      ]
        .filter(Boolean)
        .some(value => String(value).toLocaleLowerCase().includes(normalized))
    )
  }, [activePendingOrders])

  return {
    pendingOrders,
    activePendingOrders,
    pendingOrdersCount,
    /** Lista cargada y sin escrituras en curso (evita doble envío). */
    isPendingOrdersReady: (Boolean(data) || Boolean(error)) && !busy,
    /** Primera carga (para skeletons). */
    isPendingOrdersLoading: !data && !error,
    isPendingOrdersSaving: busy,
    pendingOrdersError: error ? 'No se pudo cargar la lista de espera.' : null,
    /** Estado del canal en tiempo real con los demás dispositivos. */
    pendingOrdersRealtime: realtime,
    canPersistPendingOrders: false,
    canClearPendingOrders: false,
    savePendingOrder,
    resumePendingOrder,
    removePendingOrder,
    updatePendingOrder,
    updatePendingStatus,
    clearPendingOrders,
    persistPendingOrder,
    searchPendingOrders,
    refetchPendingOrders: refetch
  }
}

