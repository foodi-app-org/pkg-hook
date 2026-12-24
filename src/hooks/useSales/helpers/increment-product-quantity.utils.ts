import { quantitySource } from './quantity-source.utils';
import { recalculateCounter } from './recalculateCounter.utils';
import { saleLimit } from './sellable-stock.utils';

import type { SendNotificationFn } from 'typesdefs';

/**
 * Increments product quantity in cart safely.
 * - Validates stock
 * - Respects free mode
 * - Avoids unnecessary mutations
 *
 * @param {Object} params
 * @param {Object} params.state - Current reducer state
 * @param {string | number} params.productId - Product identifier
 * @param {Object[]} params.productsFood - Source products list
 * @param {Function} params.sendNotification - Notification handler
 *
 * @param params.ownReservation Unidades ya reservadas por esta orden.
 * @returns {Object} Updated state
 */
export const incrementProductQuantity = ({
  state,
  productId,
  productsFood = [],
  ownReservation = {},
  sendNotification = () => {}
}: {
  state: any;
  productId: string | number;
  productsFood: any[];
  /** Units set aside by the resumed order, by pId. */
  ownReservation?: Readonly<Record<string, number>>;
  sendNotification?: SendNotificationFn;
}) => {
  const PRODUCT = state.PRODUCT.map((item: any) => {
    if (item.pId !== productId) return item

    const source = quantitySource(item, productsFood, ownReservation)
    const unitPrice = Number(source.ProPrice)
    if (!Number.isFinite(unitPrice)) return item
    const stock = saleLimit(source)

    const isFree = Boolean(item.free)
    const newQuantity = item.ProQuantity + 1

    // Stock = 0
    if (stock === 0) {
      sendNotification({
        title: 'Sin stock',
        backgroundColor: 'warning',
        description: `El producto ${item.pName} está agotado y no puede ser añadido al carrito.`
      })
      return item
    }

    // Stock exceeded
    if (newQuantity > stock) {
      sendNotification({
        title: 'Stock insuficiente',
        backgroundColor: 'warning',
        description: `No puedes agregar más unidades de ${item.pName}, stock disponible: ${stock}`
      })
      return item
    }

    return {
      ...item,
      ProQuantity: newQuantity,
      ProPrice: isFree ? 0 : newQuantity * unitPrice
    }
  })

  // Derive the counter from the real cart instead of a blind +1. If the
  // increment was blocked (no stock / stock exceeded) the quantities are
  // unchanged, so the counter stays correct automatically.
  return {
    ...state,
    counter: recalculateCounter(PRODUCT),
    PRODUCT
  }
}
