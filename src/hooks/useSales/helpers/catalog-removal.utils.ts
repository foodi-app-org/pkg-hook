/** Unit deleted from the catalog (realtime stream or the session that deleted it). */
export interface CatalogRemovedUnit { unitType: string, unitId: string | number }

export interface CatalogRemovalCartLine {
  pId?: string | number | null
  pName?: string | null
  dataExtra?: ReadonlyArray<{ exPid?: string | number | null, quantity?: number | string | null } | null> | null
}

export interface CatalogRemovalOpenExtra { exPid?: string | number | null, extraName?: string | null }

export interface CatalogRemovalNotice {
  title: string
  backgroundColor: 'warning'
  description: string
}

export interface CatalogRemovalPlan {
  /** `pId` of the lines to take out of the sale, as stored in the cart (the reducer compares strictly). */
  removePIds: Array<string | number>
  /** `exPid` of the complements to drop from the open complements list. */
  removeOpenExtraIds: string[]
  notices: CatalogRemovalNotice[]
}

export interface CatalogRemovalInput {
  units: readonly CatalogRemovedUnit[]
  cart?: ReadonlyArray<CatalogRemovalCartLine | null> | null
  openExtras?: ReadonlyArray<CatalogRemovalOpenExtra | null> | null
  /** The cart discards actions (charge in flight or cash not ready): nothing can be removed now. */
  cartLocked: boolean
}

const idsOf = (units: readonly CatalogRemovedUnit[], unitType: string): Set<string> =>
  new Set(units.filter(unit => unit.unitType === unitType).map(unit => String(unit.unitId)))

const quote = (names: readonly string[], fallback: string): string =>
  names.length > 0 ? `«${names.join(', ')}»` : fallback

const unique = (names: ReadonlyArray<string | null | undefined>): string[] =>
  Array.from(new Set(names.filter((name): name is string => Boolean(name))))

/**
 * Decides what happens to the open sale when catalog units are deleted.
 * - Product: its lines leave the sale and the cashier is told. With the cart locked the
 *   removal would be discarded, so nothing is removed and the notice says it is still there.
 * - Complement: it leaves the open list; a line that already carries it is never altered
 *   (it changes the total: whoever sells decides), the cashier is only warned.
 * @param input - Removal context.
 * @param input.units - Deleted catalog units.
 * @param input.cart - Lines of the open sale.
 * @param input.openExtras - Complements list currently open.
 * @param input.cartLocked - The cart discards actions (charge in flight or cash not ready).
 * @returns Lines to remove, complements to drop from the open list and notices to show.
 */
export function planCatalogRemoval ({ units, cart, openExtras, cartLocked }: CatalogRemovalInput): CatalogRemovalPlan {
  const lines = (cart ?? []).filter((line): line is CatalogRemovalCartLine => line !== null && line !== undefined)
  const notices: CatalogRemovalNotice[] = []

  const removedProducts = idsOf(units, 'PRODUCT')
  const dropped = new Map<string, CatalogRemovalCartLine>()
  for (const line of lines) {
    if (line.pId === null || line.pId === undefined) continue
    const key = String(line.pId)
    if (removedProducts.has(key)) dropped.set(key, line)
  }
  const removePIds = cartLocked ? [] : Array.from(dropped.values(), line => line.pId as string | number)
  if (dropped.size > 0) {
    const subject = quote(unique(Array.from(dropped.values(), line => line.pName)), 'Un producto')
    notices.push({
      title: 'Producto eliminado',
      backgroundColor: 'warning',
      description: cartLocked
        ? `${subject} fue eliminado del catálogo y sigue en la venta. Quítalo antes de cobrar.`
        : `${subject} fue eliminado del catálogo y se quitó de la venta.`
    })
  }

  const removedExtras = idsOf(units, 'EXTRA')
  if (removedExtras.size === 0) return { removePIds, removeOpenExtraIds: [], notices }
  const listed = (openExtras ?? []).filter((extra): extra is CatalogRemovalOpenExtra =>
    extra !== null && extra !== undefined && removedExtras.has(String(extra.exPid)))
  const removeOpenExtraIds = Array.from(new Set(listed.map(extra => String(extra.exPid))))
  const leaving = new Set(removePIds.map(String))
  const affected = lines.filter(line => !leaving.has(String(line.pId)) &&
    (line.dataExtra ?? []).some(extra => removedExtras.has(String(extra?.exPid)) && Number(extra?.quantity ?? 0) > 0))
  if (listed.length === 0 && affected.length === 0) return { removePIds, removeOpenExtraIds, notices }
  const subject = quote(unique(listed.map(extra => extra.extraName)), 'Un complemento')
  notices.push({
    title: 'Complemento eliminado',
    backgroundColor: 'warning',
    description: affected.length > 0
      ? `${subject} fue eliminado del catálogo y está en la venta (${unique(affected.map(line => line.pName)).join(', ')}). Quítalo antes de cobrar.`
      : `${subject} fue eliminado del catálogo y ya no está disponible.`
  })

  return { removePIds, removeOpenExtraIds, notices }
}
