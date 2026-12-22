import type { SaleSubmitNotice } from './sale-submission.utils'

type CartLines = readonly unknown[] | null | undefined

/**
 * ¿El carrito tiene consumo de la cuenta de una mesa?
 * @param lines Líneas del carrito.
 * @returns true si alguna línea viene de una mesa.
 */
export const hasTableLines = (lines: CartLines): boolean =>
  Array.isArray(lines) && lines.some(line => (line as { fromTableSession?: unknown } | null)?.fromTableSession === true)

/** Aviso al recargar mientras se cobraba una mesa: el carrito se vació y la cuenta sigue en su mesa. */
export const TABLE_CART_DROPPED: SaleSubmitNotice = {
  title: 'Vuelve a cobrar desde la mesa',
  backgroundColor: 'warning',
  description: 'La página se recargó mientras cobrabas una mesa. Vaciamos el carrito para no cobrarla dos veces: ábrela de nuevo desde Mesas. Si ya se cobró, no tendrá cuenta abierta.'
}

/**
 * Cobrar consumo de una mesa sin su cuenta crearía una venta suelta y dejaría la mesa abierta para cobrarla otra vez.
 * @param lines Líneas del carrito.
 * @param tableSessionId Cuenta que se cobra.
 * @returns Aviso que bloquea el cobro, o null.
 */
export const orphanTableCartBlock = (lines: CartLines, tableSessionId: unknown): SaleSubmitNotice | null =>
  hasTableLines(lines) && !tableSessionId
    ? {
        title: 'Vuelve a cobrar desde la mesa',
        backgroundColor: 'warning',
        description: 'Este carrito tiene productos de una mesa, pero ya no está unido a su cuenta. Vacíalo y cobra la mesa desde Mesas.'
      }
    : null

/**
 * La cuenta de una mesa ya está guardada en la mesa: ponerla en espera la dejaría cobrable en dos sitios.
 * @param lines Líneas del carrito.
 * @returns Aviso que bloquea el guardado, o null.
 */
export const tableCartSaveBlock = (lines: CartLines): SaleSubmitNotice | null =>
  hasTableLines(lines)
    ? {
        title: 'Cuenta de mesa',
        backgroundColor: 'warning',
        description: 'Este carrito es el consumo de una mesa: su cuenta ya está guardada en la mesa y no se envía a la lista de espera.'
      }
    : null
