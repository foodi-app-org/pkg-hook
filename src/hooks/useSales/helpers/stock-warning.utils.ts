import { saleLimit } from './sellable-stock.utils'

interface CartLine { pId?: unknown; pName?: string | null; ProQuantity?: unknown; manageStock?: unknown; stock?: unknown }

/**
 * Productos y cantidades del carrito: identifica la venta recién cobrada, que sigue en pantalla hasta
 * cerrar el recibo y cuyas unidades ya se descontaron.
 * @param cart Líneas del carrito.
 * @returns Firma comparable.
 */
export const cartSignature = (cart: readonly CartLine[] | null | undefined): string =>
  (cart ?? []).map(line => `${String(line?.pId)}:${Number(line?.ProQuantity)}`).join('|')

/**
 * Líneas que piden más de lo que queda tras cambiar las existencias. Avisa una vez por línea; vuelve a
 * hacerlo solo si dejó de faltar y faltó de nuevo. No cambia la cantidad: lo decide quien vende.
 * @param cart Líneas del carrito, con sus existencias ya refrescadas.
 * @param changed pIds cuyas existencias cambiaron.
 * @param warned pIds ya avisados (se actualiza).
 * @returns Textos para el cajero.
 */
export const stockWarnings = (cart: readonly CartLine[] | null | undefined, changed: ReadonlySet<string>, warned: Set<string>): string[] => {
  const messages: string[] = []
  for (const line of cart ?? []) {
    const pId = String(line?.pId)
    if (!changed.has(pId)) continue
    const limit = saleLimit(line)
    const quantity = Number(line?.ProQuantity)
    if (!(quantity > limit)) { warned.delete(pId); continue }
    if (warned.has(pId)) continue
    warned.add(pId)
    messages.push(`${line?.pName ?? 'Un producto'}: la venta lleva ${quantity} y ${limit > 0 ? `solo ${limit === 1 ? 'queda 1' : `quedan ${limit}`}` : 'ya no quedan unidades'}. Ajusta la cantidad antes de cobrar.`)
  }
  return messages
}
