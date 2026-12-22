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
 * `ownReserved` deja dicho cuánto lleva sumado: la fila que muestra la pantalla vuelve al carrito al
 * agregarla, y aplicarlo otra vez no lo duplica.
 * @param product Producto del catálogo.
 * @param credit Unidades apartadas por pId.
 * @returns Producto con `availableStock` ajustado.
 */
export const withOwnReservation = <T extends { pId?: unknown; availableStock?: unknown; ownReserved?: unknown }>(
  product: T,
  credit: Readonly<Record<string, number>>
): T => {
  const extra = product?.pId === null || product?.pId === undefined ? 0 : credit[String(product.pId)] ?? 0
  if (typeof product?.availableStock !== 'number') return product
  const applied = Number(product.ownReserved ?? 0) || 0
  return extra === applied ? product : { ...product, availableStock: product.availableStock - applied + extra, ownReserved: extra }
}

type ExtraRow = { exPid?: unknown; stock?: unknown; availableStock?: unknown }
type LineWithExtras = { pId?: unknown; dataExtra?: ReadonlyArray<{ exPid?: unknown; quantity?: unknown }> | null; fromTableSession?: unknown }

/**
 * Unidades de complementos que suman unas líneas, por exPid. La cantidad de un complemento es la
 * total de su línea (no se multiplica por la del producto), igual que la reserva del servidor.
 * @param lines Líneas de una orden o del carrito.
 * @returns Unidades por exPid.
 */
export const extraUnits = (lines: ReadonlyArray<LineWithExtras> | null | undefined): Record<string, number> =>
  reservationCredit((lines ?? []).flatMap(line => (line?.dataExtra ?? []).map(extra => ({ pId: extra?.exPid, ProQuantity: extra?.quantity }))))

/**
 * Límite de cada complemento para la línea que se edita: lo disponible más lo que la orden retomada ya
 * tiene apartado, menos lo que piden las demás líneas del carrito. Una línea de mesa consume su propia
 * reserva: parte de lo físico (misma regla que `quantitySource`).
 * @param extras Complementos con sus existencias del catálogo.
 * @param pId Producto cuya línea se edita.
 * @param cart Líneas del carrito.
 * @param credit Unidades apartadas por la orden retomada, por exPid.
 * @returns Complementos con `availableStock` ajustado (el mismo objeto si nada cambia).
 */
export const withExtraLimits = <T extends ExtraRow>(
  extras: readonly T[],
  pId: unknown,
  cart: ReadonlyArray<LineWithExtras> | null | undefined,
  credit: Readonly<Record<string, number>>
): T[] => {
  const lines = cart ?? []
  const fromTable = lines.some(line => String(line?.pId) === String(pId) && line?.fromTableSession === true)
  const others = extraUnits(lines.filter(line => String(line?.pId) !== String(pId)))
  return extras.map(extra => {
    const id = String(extra?.exPid)
    const base = fromTable || typeof extra.availableStock !== 'number' ? Number(extra.stock ?? 0) || 0 : extra.availableStock + (credit[id] ?? 0)
    const available = Math.max(0, base - (others[id] ?? 0))
    return available === extra.availableStock ? extra : { ...extra, availableStock: available }
  })
}

/**
 * Complementos abiertos con las existencias del evento de disponibilidad. Solo recalcula los que cambiaron:
 * los demás ya traen su límite.
 * @param extras Complementos abiertos.
 * @param fresh Existencias por exPid.
 * @param limit Aplica el límite de la línea a una fila con existencias del catálogo.
 * @returns Los complementos (el mismo arreglo si ninguno cambió).
 */
export const withFreshExtras = <T extends ExtraRow>(extras: T[], fresh: ReadonlyMap<string, object>, limit: (row: T) => T): T[] =>
  extras.some(extra => fresh.has(String(extra?.exPid)))
    ? extras.map(extra => {
      const stock = fresh.get(String(extra?.exPid))
      return stock ? limit({ ...extra, ...stock }) : extra
    })
    : extras
