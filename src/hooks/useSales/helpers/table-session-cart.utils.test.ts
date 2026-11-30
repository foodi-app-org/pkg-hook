import { tableSessionToCart } from './table-session-cart.utils'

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
      dataExtra: [{ exPid: 'cheese', quantity: 3, extraPrice: 1000, newExtraPrice: 3000 }]
    })
  })

  it('conserva decimales exactos', () => {
    const [soda] = tableSessionToCart([{ pId: 'soda', productName: 'Gaseosa', quantity: 3, unitPrice: '3500.50', status: 'ACTIVE' }])
    expect(soda.ProPrice).toBe(10501.5)
  })
})
