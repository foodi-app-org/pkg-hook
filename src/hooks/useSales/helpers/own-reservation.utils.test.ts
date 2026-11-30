import { reservationCredit, withOwnReservation } from './own-reservation.utils'

describe('reserva propia de la orden retomada', () => {
  it('suma por producto e ignora líneas inválidas', () => {
    expect(reservationCredit([
      { pId: 'a', ProQuantity: 2 },
      { pId: 'a', ProQuantity: 1 },
      { pId: 'b', ProQuantity: 0 },
      { ProQuantity: 4 }
    ])).toEqual({ a: 3 })
    expect(reservationCredit(null)).toEqual({})
  })

  it('devuelve al stock vendible solo lo apartado por esta orden', () => {
    const product = { pId: 'a', availableStock: 0, stock: 3 }
    expect(withOwnReservation(product, { a: 3 }).availableStock).toBe(3)
    expect(withOwnReservation(product, { b: 3 })).toBe(product)
    const legacy = { pId: 'a', stock: 3 }
    expect(withOwnReservation(legacy, { a: 3 })).toBe(legacy)
  })
})
