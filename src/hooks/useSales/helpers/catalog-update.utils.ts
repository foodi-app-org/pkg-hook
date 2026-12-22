/** Unidad del catálogo cuyos datos cambiaron (socket u otra pestaña). */
export interface CatalogUpdatedUnit { unitType: string, unitId: string | number }

/**
 * ¿La venta abierta tiene alguna línea del producto que cambió? Solo entonces se reprecia
 * (una portada o un producto que no está en el carrito no tocan la venta).
 * @param units - Unidades cambiadas.
 * @param cart - Líneas del carrito.
 * @returns true si alguna línea es de un producto cambiado.
 */
export const cartAffectedByCatalogUpdate = (
  units: readonly CatalogUpdatedUnit[],
  cart: ReadonlyArray<{ pId?: unknown } | null | undefined> | null | undefined
): boolean => {
  const changed = new Set(units.filter(unit => unit.unitType === 'PRODUCT').map(unit => String(unit.unitId)))
  if (changed.size === 0 || !Array.isArray(cart)) return false
  return cart.some(line => line?.pId !== undefined && line?.pId !== null && changed.has(String(line.pId)))
}
