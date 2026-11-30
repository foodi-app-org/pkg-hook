import type { ApolloCache } from '@apollo/client'

export interface UnitAvailability {
  unitType: string
  unitId: string
  onHand: number
  reserved: number
  available: number
  shortage: number
  managed: boolean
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
  for (const unit of units) {
    const key = `${unit.unitType}:${unit.unitId}`
    if ((versions.get(key) ?? -1) >= version) continue
    versions.set(key, version)
    const id = unit.unitType === 'EXTRA'
      ? cache.identify({ __typename: 'ExtProductFood', exPid: unit.unitId })
      : cache.identify({ __typename: 'ProductFood', pId: unit.unitId })
    if (!id) continue
    const changed = cache.modify({
      id,
      fields: {
        stock: () => unit.onHand,
        reservedStock: () => unit.reserved,
        availableStock: () => unit.available,
        shortageStock: () => unit.shortage
      },
      broadcast: true
    })
    if (changed) updated += 1
  }

  return updated
}
