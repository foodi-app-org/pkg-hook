import { withOwnReservation } from './own-reservation.utils'

type Row = Record<string, any>

/**
 * Catalog row that rules the quantity of a cart line (unit price and sellable units).
 * - The catalog on screen is a page (search, category): a line outside it keeps the data it was added with.
 * - Units set aside by the resumed order belong to this cart.
 * - A line of an open table consumes its own reservation when charged, so physical stock is its limit.
 * @param line - Cart line.
 * @param productsFood - Catalog rows on screen.
 * @param credit - Units set aside by the resumed order, by pId.
 * @returns Row with unit `ProPrice`, `manageStock` and stock.
 */
export const quantitySource = (line: Row, productsFood: readonly Row[], credit: Readonly<Record<string, number>> = {}): Row => {
  const row = productsFood.find(product => String(product?.pId) === String(line?.pId))
  if (!row) return { ...line, ProPrice: Number(line?.unitPrice) }
  if (line?.fromTableSession === true) return { ...row, availableStock: undefined }
  return withOwnReservation(row, credit)
}
