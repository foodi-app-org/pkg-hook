export const PENDING_SALE_CLOSED_MESSAGE = 'La orden en espera ya no está activa; puedes cobrar el carrito como venta nueva'

/**
 * El back rechazó la venta porque la orden en espera vinculada ya no está activa
 * (cobrada, cancelada o borrada desde otro dispositivo): `pendingSale.NOT_FOUND` / `pendingSale.CLOSED`.
 * @param errors `errors[]` de `registerSalesStore`.
 * @returns true si hay que desvincular la orden del carrito.
 */
export const isPendingSaleClosed = (errors: ReadonlyArray<{ type?: string | null } | null> | null | undefined): boolean =>
  Array.isArray(errors) && errors.some(error => error?.type === 'pendingSale.NOT_FOUND' || error?.type === 'pendingSale.CLOSED')
