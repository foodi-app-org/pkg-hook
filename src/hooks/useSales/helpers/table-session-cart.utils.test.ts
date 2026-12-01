import { cartToTableItems, tableSessionToCart } from './table-session-cart.utils'

describe('tableSessionToCart', () => {
  it('agrupa por producto, suma extras por exPid e ignora anulados', () => {
    const cart = tableSessionToCart([
      { pId: 'burger', productName: 'Hamburguesa', quantity: 2, unitPrice: '7000.00', status: 'ACTIVE', comment: 'sin cebolla',
        extras: [{ exPid: 'cheese', name: 'Queso', unitPrice: '1000.00', quantity: 1 }] },
      { pId: 'burger', productName: 'Hamburguesa', quantity: 1, unitPrice: '7000.00', status: 'ACTIVE', comment: 'bien asada',
        extras: [{ exPid: 'cheese', name: 'Queso', unitPrice: '1000.00', quantity: 2 }] },
      { pId: 'soda', productName: 'Gaseosa', quantity: 1, unitPrice: '3500.50', status: 'VOID' }
    ])
    expect(cart).toHaveLength(1)
    expect(cart[0]).toMatchObject({
      pId: 'burger', ProQuantity: 3, ProPrice: 21000, unitPrice: 7000, comment: 'sin cebolla · bien asada', fromTableSession: true,
      dataExtra: [{ pId: 'burger', exPid: 'cheese', exState: 1, extraName: 'Queso', quantity: 3, extraPrice: 1000, newExtraPrice: 3000 }]
    })
  })

  it('conserva decimales exactos', () => {
    const [soda] = tableSessionToCart([{ pId: 'soda', productName: 'Gaseosa', quantity: 3, unitPrice: '3500.50', status: 'ACTIVE' }])
    expect(soda.ProPrice).toBe(10501.5)
  })
})

describe('tableSessionToCart MON-3 (decimal exacto)', () => {
  it('1,005 no se redondea con error binario: 1.005 × 1 se rechaza (fracción de centavo)', () => {
    expect(() => tableSessionToCart([{ pId: 'x', productName: 'X', quantity: 1, unitPrice: '1.005', status: 'ACTIVE' }])).toThrow('Importe inválido')
  })
  it('0,10 × 3 = 0,30 y 1.190.000,10 × 7 = 8.330.000,70 exactos', () => {
    const [a] = tableSessionToCart([{ pId: 'a', productName: 'A', quantity: 3, unitPrice: '0.10', status: 'ACTIVE',
      extras: [{ exPid: 'e', name: 'E', unitPrice: '0.10', quantity: 1 }, { exPid: 'e', name: 'E', unitPrice: '0.10', quantity: 2 }] }])
    expect(a.ProPrice).toBe(0.3)
    expect(a.dataExtra[0].newExtraPrice).toBe(0.3)
    const [b] = tableSessionToCart([{ pId: 'b', productName: 'B', quantity: 7, unitPrice: '1190000.10', status: 'ACTIVE' }])
    expect(b.ProPrice).toBe(8330000.7)
  })
})

describe('cartToTableItems', () => {
  it('envía solo extras y opcionales seleccionados, con la observación', () => {
    const items = cartToTableItems([
      { pId: 'burger', ProQuantity: 2, comment: ' sin cebolla ', dataExtra: [{ exPid: 'cheese', quantity: 1 }, { exPid: 'bacon', quantity: 0 }], dataOptional: [] },
      { pId: 'soda', ProQuantity: 0 }
    ])
    expect(items).toEqual([{ pId: 'burger', quantity: 2, extras: [{ exPid: 'cheese', quantity: 1 }], optionals: [], comment: 'sin cebolla' }])
  })
})

