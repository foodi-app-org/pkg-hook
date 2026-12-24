import { toSaleLineInput } from './extra-input.utils'
import { setStockOrigin } from './stock-origin.utils'
import { cartToTableItems } from './table-session-cart.utils'

import type { SalesState } from '../types'

const state = { PRODUCT: [{ pId: 'a', ProQuantity: 2, ProPrice: 100 }, { pId: 'b', ProQuantity: 1, ProPrice: 50 }], totalAmount: 150 } as unknown as SalesState
const chosen = setStockOrigin(state, { pId: 'a', stockOrigin: 'LOT:1', stockOriginLabel: 'Lote 1' })

describe('origen de las unidades en el carrito', () => {
  it('solo cambia la línea elegida y conserva precios y total', () => {
    expect(chosen.PRODUCT[0]).toEqual({ pId: 'a', ProQuantity: 2, ProPrice: 100, stockOrigin: 'LOT:1', stockOriginLabel: 'Lote 1' })
    expect(chosen.PRODUCT[1]).toBe(state.PRODUCT[1])
    expect(chosen.totalAmount).toBe(150)
  })
  it('volver a automático quita el campo; un producto que no está no cambia nada', () => {
    expect(setStockOrigin(chosen, { pId: 'a', stockOrigin: null }).PRODUCT[0]).toEqual(state.PRODUCT[0])
    expect(setStockOrigin(state, { pId: 'z', stockOrigin: 'LOT:1' })).toBe(state)
  })
  it('viaja en la venta y en la cuenta de mesa solo si alguien eligió; el texto nunca', () => {
    expect(chosen.PRODUCT.map(line => toSaleLineInput(line as never)).map(line => [line.stockOrigin, 'stockOrigin' in line, 'stockOriginLabel' in line])).toEqual([['LOT:1', true, false], [undefined, false, false]])
    expect(cartToTableItems(chosen.PRODUCT as never)).toEqual([
      { pId: 'a', quantity: 2, extras: [], optionals: [], stockOrigin: 'LOT:1' }, { pId: 'b', quantity: 1, extras: [], optionals: [] }])
  })
})
