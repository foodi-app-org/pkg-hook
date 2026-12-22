import { extraUnits, reservationCredit, withExtraLimits, withFreshExtras, withOwnReservation } from './own-reservation.utils'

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
    // Agregar la fila que ya lo trae sumado, o hacerlo cuando la orden se descartó.
    const shown = withOwnReservation({ pId: 'a', availableStock: 3, stock: 5 }, { a: 2 })
    expect(shown.availableStock).toBe(5)
    expect(withOwnReservation(shown, { a: 2 }).availableStock).toBe(5)
    expect(withOwnReservation(shown, {}).availableStock).toBe(3)
    const legacy = { pId: 'a', stock: 3 }
    expect(withOwnReservation(legacy, { a: 3 })).toBe(legacy)
  })
})

describe('límite de los complementos', () => {
  const cheese = { exPid: 'x', extraName: 'Queso', manageStock: true, stock: 3, availableStock: 1 }
  const line = (pId: string, quantity: number, extra = {}) => ({ pId, ProQuantity: 5, dataExtra: [{ exPid: 'x', quantity }], ...extra })

  it('suma por complemento la cantidad de cada línea, sin multiplicar por la del producto', () => {
    expect(extraUnits([line('a', 2), line('b', 1), { pId: 'c' }, { pId: 'd', dataExtra: null }])).toEqual({ x: 3 })
    expect(extraUnits(undefined)).toEqual({})
  })

  it('la orden retomada recupera lo suyo: con 3 físicas y 2 apartadas puede llevar 3', () => {
    const cart = [line('a', 2)]
    expect(withExtraLimits([cheese], 'a', cart, extraUnits(cart))[0].availableStock).toBe(3)
    expect(withExtraLimits([cheese], 'a', cart, {})[0]).toBe(cheese)
  })

  it('lo que piden las demás líneas no se puede volver a pedir', () => {
    const cart = [line('a', 1), line('b', 1)]
    expect(withExtraLimits([cheese], 'a', cart, extraUnits(cart))[0].availableStock).toBe(2)
    expect(withExtraLimits([cheese], 'a', [line('b', 4)], {})[0].availableStock).toBe(0)
  })

  it('una línea de mesa parte de lo físico', () => {
    expect(withExtraLimits([cheese], 'a', [line('a', 2, { fromTableSession: true })], {})[0].availableStock).toBe(3)
  })
})

describe('complementos abiertos cuando cambian las existencias', () => {
  it('recalcula solo el que cambió y conserva lo elegido', () => {
    const open = [{ exPid: 'x', quantity: 2, stock: 3, availableStock: 3 }, { exPid: 'y', quantity: 1, stock: 9, availableStock: 9 }]
    const limit = <T extends { exPid?: unknown }>(row: T): T => withExtraLimits([row], 'a', [], { x: 2, y: 2 })[0]
    const next = withFreshExtras(open, new Map([['x', { stock: 2, availableStock: 0 }]]), limit)
    expect(next[0]).toMatchObject({ quantity: 2, stock: 2, availableStock: 2 })
    expect(next[1]).toBe(open[1])
    expect(withFreshExtras(open, new Map([['z', { stock: 0 }]]), limit)).toBe(open)
  })
})
