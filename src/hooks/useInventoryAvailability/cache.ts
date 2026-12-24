import type { ApolloCache } from '@apollo/client'

export interface UnitAvailability {
  unitType: string
  unitId: string
  onHand: number
  reserved: number
  available: number
  shortage: number
  managed: boolean
  /** Parte de `reserved` apartada por daño o vencimiento; un servidor anterior no la envía. */
  blocked?: number | null
  /** Unidades del producto en cuentas abiertas y pedidos en espera, controle o no inventario; un servidor anterior no la envía. */
  openOrders?: number | null
}

type AvailabilityListener = (units: readonly UnitAvailability[]) => void
const availabilityListeners = new Set<AvailabilityListener>()

/**
 * Lets state outside the Apollo cache (e.g. the open sale) follow the availability events, including
 * units that are not on any cached page. Stale and duplicated versions are not delivered.
 * @param listener - Called with the units just applied.
 * @returns Unsubscribe function.
 */
export const onUnitsAvailability = (listener: AvailabilityListener): (() => void) => {
  availabilityListeners.add(listener)

  return () => { availabilityListeners.delete(listener) }
}

/**
 * Applies committed availability to the cached catalog units it concerns only
 * (no refetch). `versions` keeps the last version applied per unit: an older or
 * duplicated event never overwrites newer data.
 * @param cache - Apollo cache.
 * @param units - Units of one availability event.
 * @param version - Event version (ms, monotonic per store).
 * @param versions - Last applied version per unit (mutated).
 * @returns Number of cached units updated.
 */
export function applyAvailability (cache: ApolloCache<unknown>, units: readonly UnitAvailability[], version: number, versions: Map<string, number>): number {
  let updated = 0
  const current: UnitAvailability[] = []
  for (const unit of units) {
    const key = `${unit.unitType}:${unit.unitId}`
    if ((versions.get(key) ?? -1) >= version) continue
    versions.set(key, version)
    current.push(unit)
    const id = unit.unitType === 'EXTRA'
      ? cache.identify({ __typename: 'ExtProductFood', exPid: unit.unitId })
      : cache.identify({ __typename: 'ProductFood', pId: unit.unitId })
    if (!id) continue
    const changed = cache.modify({
      id,
      fields: {
        stock: () => unit.onHand,
        // Control turned on or off elsewhere: without it an open till keeps blocking (or overselling) the product.
        manageStock: (current: unknown) => typeof unit.managed === 'boolean' ? unit.managed : current,
        reservedStock: () => unit.reserved,
        // Sin el dato se conserva el que había: apartado y en pedidos son cifras distintas.
        blockedStock: (current: unknown) => typeof unit.blocked === 'number' ? unit.blocked : current,
        availableStock: () => unit.available,
        shortageStock: () => unit.shortage,
        // Sin control de inventario no hay reserva: es lo único que dice que el producto ya está en un pedido.
        openOrderUnits: (current: unknown) => typeof unit.openOrders === 'number' ? unit.openOrders : current
      },
      broadcast: true
    })
    if (changed) updated += 1
  }
  if (current.length > 0) {
    for (const listener of Array.from(availabilityListeners)) {
      try { listener(current) } catch { /* one listener must not break the others */ }
    }
  }

  return updated
}

export interface RemovedUnit { unitType: string; unitId: string }

type ReadField = (fieldName: string, from?: unknown) => unknown

/** Catalog lists (ROOT_QUERY fields, every argument variant) that hold each kind of unit. */
const CATALOG_LISTS: Record<'PRODUCT' | 'EXTRA', { typename: string, keyField: string, rootFields: readonly string[], nestedFields: readonly string[] }> = {
  // `productFoodsAll` is `{ data: [ProductFood] }`; `getCatProductsWithProduct` holds categories,
  // each with its own `productFoodsAll: [ProductFood]` (inline or as a normalized category).
  PRODUCT: { typename: 'ProductFood', keyField: 'pId', rootFields: ['productFoodsAll', 'getCatProductsWithProduct'], nestedFields: ['productFoodsAll'] },
  EXTRA: { typename: 'ExtProductFood', keyField: 'exPid', rootFields: ['ExtProductFoodsAll'], nestedFields: [] }
}

interface PruneContext {
  readField: ReadField
  isUnit: (item: unknown, readField: ReadField) => boolean
  /** Other normalized entities found on the way (categories): their lists are pruned afterwards. */
  nested: Set<string>
  hits: number
}

const refOf = (value: unknown): string | null => {
  const ref = (value as { __ref?: unknown } | null)?.__ref

  return typeof ref === 'string' ? ref : null
}

/**
 * Returns `value` without the list items that are the removed unit. Untouched branches keep
 * their identity so Apollo only rewrites (and broadcasts) the lists that changed.
 * @param value - Stored field value (list, inline object, reference or scalar).
 * @param context - Unit matcher and accumulators of the current removal.
 * @returns The pruned value, or `value` itself when nothing was removed.
 */
const pruneLists = (value: unknown, context: PruneContext): unknown => {
  if (Array.isArray(value)) {
    let changed = false
    const next: unknown[] = []
    for (const item of value) {
      if (context.isUnit(item, context.readField)) { changed = true; context.hits += 1; continue }
      const pruned = pruneLists(item, context)
      if (pruned !== item) changed = true
      next.push(pruned)
    }

    return changed ? next : value
  }
  if (value === null || typeof value !== 'object') return value
  const ref = refOf(value)
  if (ref !== null) { context.nested.add(ref); return value }
  let changed = false
  const next: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    const pruned = pruneLists(child, context)
    if (pruned !== child) changed = true
    next[key] = pruned
  }

  return changed ? next : value
}

/**
 * Drops deleted catalog units from the catalog LISTS of the cache, so every view reading
 * them updates without a refetch. The entity itself is kept: it is also referenced from
 * object fields (table session lines, order lines, `productFoodsOne`); evicting it would
 * leave those queries incomplete, Apollo would refetch them and the answer could bring
 * the unit back into the catalog.
 * @param cache - Apollo cache.
 * @param units - Deleted units.
 * @returns Number of units removed from at least one cached list.
 */
export function removeUnits (cache: ApolloCache<unknown>, units: readonly RemovedUnit[]): number {
  let removed = 0
  for (const unit of units) {
    const lists = CATALOG_LISTS[unit.unitType === 'EXTRA' ? 'EXTRA' : 'PRODUCT']
    const unitId = String(unit.unitId)
    const context: PruneContext = {
      readField: () => undefined,
      isUnit: (item, readField) => item !== null && typeof item === 'object' &&
        readField('__typename', item) === lists.typename && String(readField(lists.keyField, item)) === unitId,
      nested: new Set<string>(),
      hits: 0
    }
    const modifier = (value: unknown, details: { readField: unknown }): unknown => {
      context.readField = details.readField as ReadField

      return pruneLists(value, context)
    }
    const fieldsOf = (names: readonly string[]): Record<string, typeof modifier> =>
      Object.fromEntries(names.map(name => [name, modifier]))
    cache.modify({ id: 'ROOT_QUERY', fields: fieldsOf(lists.rootFields), broadcast: true })
    if (lists.nestedFields.length > 0) {
      const visited = new Set<string>()
      for (let pending = Array.from(context.nested); pending.length > 0; pending = Array.from(context.nested).filter(id => !visited.has(id))) {
        for (const id of pending) {
          visited.add(id)
          cache.modify({ id, fields: fieldsOf(lists.nestedFields), broadcast: true })
        }
      }
    }
    if (context.hits > 0) removed += 1
  }

  return removed
}

type RemovalListener = (units: readonly RemovedUnit[]) => void
const removalListeners = new Set<RemovalListener>()

/**
 * Lets state that lives outside the Apollo cache (e.g. the open sale) react to deleted units.
 * @param listener - Called with the deleted units.
 * @returns Unsubscribe function.
 */
export const onCatalogUnitsRemoved = (listener: RemovalListener): (() => void) => {
  removalListeners.add(listener)

  return () => { removalListeners.delete(listener) }
}

/**
 * Removes the units from the cache and tells the listeners. Used by the realtime stream
 * and by the session that performed the deletion (it must not wait for its own event).
 * @param cache - Apollo cache.
 * @param units - Deleted units.
 * @returns Number of units removed from at least one cached list.
 */
export const notifyCatalogUnitsRemoved = (cache: ApolloCache<unknown>, units: readonly RemovedUnit[]): number => {
  const removed = removeUnits(cache, units)
  for (const listener of Array.from(removalListeners)) {
    try { listener(units) } catch { /* one listener must not break the others */ }
  }

  return removed
}

type UpdateListener = (units: readonly RemovedUnit[]) => void
const updateListeners = new Set<UpdateListener>()

/**
 * Lets state outside the Apollo cache (e.g. the open sale) react to catalog data that changed
 * (a price), whether the news came from the socket or from another tab.
 * @param listener - Called with the changed units.
 * @returns Unsubscribe function.
 */
export const onCatalogUnitsUpdated = (listener: UpdateListener): (() => void) => {
  updateListeners.add(listener)

  return () => { updateListeners.delete(listener) }
}

/**
 * Tells the listeners which units changed (the cache refresh is the caller's job).
 * @param units - Changed units; none = nothing specific to reprice.
 */
export const notifyCatalogUnitsUpdated = (units: readonly RemovedUnit[]): void => {
  if (units.length === 0) return
  for (const listener of Array.from(updateListeners)) {
    try { listener(units) } catch { /* one listener must not break the others */ }
  }
}
