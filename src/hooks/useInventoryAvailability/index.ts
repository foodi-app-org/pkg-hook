import { gql, useApolloClient } from '@apollo/client'
import { useEffect, useRef, useState } from 'react'

import { GET_ALL_EXTRA_PRODUCT, GET_ALL_PRODUCT_STORE, GET_ONE_PRODUCTS_FOOD } from '../useProductsFood/queriesStore'

import { applyAvailability, notifyCatalogUnitsRemoved, notifyCatalogUnitsUpdated, type UnitAvailability } from './cache'
import { subscribeCatalogUnitsUpdated } from './catalog-broadcast'

export { applyAvailability, notifyCatalogUnitsRemoved, notifyCatalogUnitsUpdated, onCatalogUnitsRemoved, onCatalogUnitsUpdated, type RemovedUnit, removeUnits, type UnitAvailability } from './cache'
export { publishCatalogUnitsUpdated, subscribeCatalogUnitsUpdated, type UpdatedUnit } from './catalog-broadcast'

export const INVENTORY_AVAILABILITY = gql`
  subscription inventoryAvailability($storeId: String!) {
    inventoryAvailability(storeId: $storeId) {
      eventId
      kind
      storeId
      version
      units { unitType unitId onHand reserved available shortage managed blocked openOrders }
    }
  }
`

export const INVENTORY_COMMITMENTS = gql`
  query inventoryCommitments($unitType: String!, $unitId: ID!) {
    inventoryCommitments(unitType: $unitType, unitId: $unitId) {
      reservationId tableId tableName sessionId quantity outstanding createdBy createdAt
    }
  }
`

interface AvailabilityEvent { eventId: string; kind: string; storeId: string; version: number; units: UnitAvailability[] }

/**
 * Errors that a retry cannot fix (no permission / wrong store): stop instead of retrying forever.
 * @param error - Socket/subscription error.
 * @returns Whether retrying is pointless.
 */
export const isPermanentSocketError = (error: unknown): boolean =>
  /FORBIDDEN|TENANT_ACCESS_DENIED|INVALID_TENANT|STORE_ACCESS/i.test(JSON.stringify(error ?? {}) + String((error as Error)?.message ?? ''))

/**
 * Realtime inventory availability of the store. Mount ONCE (e.g. in the layout):
 * a single socket subscription keeps every catalog card in the cache current.
 * - CHANGE: patches only the affected units (stale/duplicate versions ignored).
 * - UPDATED: catalog data other than stock changed (a cover image, a price): refetches the active catalog
 *   queries and tells `onCatalogUnitsUpdated` listeners which units changed (the open sale reprices).
 * - Another tab of this browser that edited the catalog (BroadcastChannel) is handled like UPDATED,
 *   even with the socket down or skipped.
 * - REMOVED: drops the deleted units from the cache and tells `onCatalogUnitsRemoved` listeners.
 * - READY (every (re)connection): refreshes the active catalog query once.
 * - The stream reconnects with backoff when it ends (rotated credentials, restarts).
 * @param root0 - Options.
 * @param root0.storeId - Store of the session (must match the socket tenant).
 * @param root0.skip - Disable the subscription.
 * @returns Connection status.
 */
export const useInventoryAvailability = ({ storeId, skip = false }: { storeId?: string | null; skip?: boolean }) => {
  const client = useApolloClient()
  const versions = useRef(new Map<string, number>())
  const seen = useRef<string[]>([])
  const floor = useRef(0)
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live' | 'reconnecting' | 'denied'>('idle')

  // Otra pestaña de este navegador editó el catálogo: no depende del socket (caído, sin permiso o
  // en reconexión). El caché del catálogo se relee y la venta abierta reprecia sus líneas.
  useEffect(() => subscribeCatalogUnitsUpdated((units) => {
    try { for (const fieldName of ['productFoodsAll', 'productFoodsOne']) client.cache.evict({ id: 'ROOT_QUERY', fieldName }); client.cache.gc() } catch { /* cache is not authoritative */ }
    void client.refetchQueries({ include: [GET_ALL_PRODUCT_STORE, GET_ALL_EXTRA_PRODUCT, GET_ONE_PRODUCTS_FOOD] }).catch(() => undefined)
    notifyCatalogUnitsUpdated(units)
  }), [client])

  useEffect(() => {
    if (skip || !storeId) {
      setStatus('idle')
      return undefined
    }
    let disposed = false
    let attempt = 0
    let retry: ReturnType<typeof setTimeout> | null = null
    let current: { unsubscribe: () => void } | null = null
    const handle = (event: AvailabilityEvent): void => {
      if (seen.current.includes(event.eventId)) return
      seen.current.push(event.eventId)
      if (seen.current.length > 500) seen.current.splice(0, seen.current.length - 500)
      if (event.kind === 'READY') {
        // Events may have been missed while disconnected: resync the catalog once, and
        // ignore any change older than this point (it could overwrite the fresh read).
        floor.current = event.version
        versions.current.clear()
        void client.refetchQueries({ include: [GET_ALL_PRODUCT_STORE] })
        return
      }
      if (event.version < floor.current) return
      if (event.kind === 'UPDATED') {
        // Datos del catálogo distintos del stock (p. ej. la portada de un producto o de un
        // complemento): se refrescan las consultas activas del catálogo y del detalle del producto.
        void client.refetchQueries({ include: [GET_ALL_PRODUCT_STORE, GET_ALL_EXTRA_PRODUCT, GET_ONE_PRODUCTS_FOOD] })
        notifyCatalogUnitsUpdated(event.units ?? [])
        return
      }
      if (event.kind === 'REMOVED') {
        // Deleted from the catalog (possibly by another session): gone from every view at once.
        notifyCatalogUnitsRemoved(client.cache, event.units)
        return
      }
      applyAvailability(client.cache, event.units, event.version, versions.current)
    }
    const connect = (): void => {
      if (disposed) return
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting')
      current = client.subscribe<{ inventoryAvailability: AvailabilityEvent }>({ query: INVENTORY_AVAILABILITY, variables: { storeId } }).subscribe({
        next: ({ data }) => {
          attempt = 0
          setStatus('live')
          const event = data?.inventoryAvailability
          if (event && event.storeId === storeId) handle(event)
        },
        error: (error: unknown) => {
          if (isPermanentSocketError(error)) {
            disposed = true
            setStatus('denied')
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
      retry = setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5)))
      attempt += 1
    }
    connect()

    return () => {
      disposed = true
      if (retry) clearTimeout(retry)
      current?.unsubscribe()
    }
  }, [client, storeId, skip])

  return { status }
}
