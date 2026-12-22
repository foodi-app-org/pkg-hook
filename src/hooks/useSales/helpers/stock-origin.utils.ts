import type { SalesState } from '../types'

export interface StockOriginChoice {
  pId: string
  /** `LOT:<id>`, `SUPPLIER:<id>` o `GROUP:OWN|SUPPLIER|OTHER`; null = automático (primero lo más antiguo). */
  stockOrigin: string | null
  /** Texto que ve el cajero; no viaja al servidor. */
  stockOriginLabel?: string | null
}

/**
 * Guarda en la línea de qué origen deben salir sus unidades. No cambia precios ni cantidades.
 * @param state estado del carrito.
 * @param choice producto y origen elegido.
 * @returns el mismo estado si la línea no existe.
 */
export const setStockOrigin = (state: SalesState, choice: StockOriginChoice): SalesState => {
  if (!state.PRODUCT.some(product => product.pId === choice.pId)) return state
  return {
    ...state,
    PRODUCT: state.PRODUCT.map(product => {
      if (product.pId !== choice.pId) return product
      const line: typeof product & Partial<StockOriginChoice> = { ...product }
      delete line.stockOrigin
      delete line.stockOriginLabel
      return choice.stockOrigin ? { ...line, stockOrigin: choice.stockOrigin, stockOriginLabel: choice.stockOriginLabel ?? null } : line
    })
  }
}
