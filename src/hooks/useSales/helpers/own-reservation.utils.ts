/**
 * Unidades que la orden retomada tiene apartadas, por producto. Esas unidades ya
 * no figuran en `availableStock` (el servidor las cuenta como comprometidas), pero
 * son de este carrito: al cobrar, la venta consume primero esa reserva.
 * @param products Líneas guardadas de la orden en curso (o nada si no hay).
 * @returns Unidades apartadas por pId.
 */
export const reservationCredit = (
  products: ReadonlyArray<{ pId?: unknown; ProQuantity?: unknown }> | null | undefined
): Record<string, number> => {
  const credit: Record<string, number> = {}
  for (const line of products ?? []) {
    const pId = line?.pId === null || line?.pId === undefined ? '' : String(line.pId)
    const quantity = Number(line?.ProQuantity)
    if (pId === '' || !Number.isFinite(quantity) || quantity <= 0) continue
    credit[pId] = (credit[pId] ?? 0) + Math.trunc(quantity)
  }
  return credit
}

/**
 * Suma al stock vendible lo que la orden retomada ya tiene apartado.
 * Devuelve el mismo objeto si no hay nada que sumar (no rompe memoización).
 * @param product Producto del catálogo.
 * @param credit Unidades apartadas por pId.
 * @returns Producto con `availableStock` ajustado.
 */
export const withOwnReservation = <T extends { pId?: unknown; availableStock?: unknown }>(
  product: T,
  credit: Readonly<Record<string, number>>
): T => {
  const extra = product?.pId === null || product?.pId === undefined ? 0 : credit[String(product.pId)] ?? 0
  if (extra <= 0 || typeof product.availableStock !== 'number') return product
  return { ...product, availableStock: product.availableStock + extra }
}
