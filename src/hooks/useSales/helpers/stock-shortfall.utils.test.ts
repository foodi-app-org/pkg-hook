import { adjustLineQuantity, applyStockShortfall, planStockShortfallAdjust, shortfallBreakdown, stockShortfallOf, type StockShortfall } from './stock-shortfall.utils'

import type { SalesState } from '../types'

describe('stockShortfallOf', () => {
  it('toma el primer stock.insufficient con producto y su desglose', () => {
    const shortfall = stockShortfallOf([
      { type: 'validation', message: 'x' },
      { type: 'stock.insufficient', message: 'Solo hay 2', context: { pId: 'p1', value: 5, limit: 2, reserved: 4, onHand: 6 } }
    ])
    expect(shortfall).toEqual({ pId: 'p1', unitType: 'PRODUCT', name: null, requested: 5, available: 2, reserved: 4, onHand: 6, message: 'Solo hay 2' })
    expect(shortfallBreakdown(shortfall!)).toBe('Existencias 6 · Reservadas 4 · Disponibles 2')
  })

  it('sin producto (servidor antiguo) o sin error de stock: null; límite negativo se recorta a 0', () => {
    expect(stockShortfallOf([{ type: 'stock.insufficient', context: { value: 5, limit: 2 } }])).toBeNull()
    expect(stockShortfallOf(null)).toBeNull()
    expect(stockShortfallOf([{ type: 'stock.insufficient', context: { pId: 'p1', limit: -3 } }])?.available).toBe(0)
    expect(shortfallBreakdown({ onHand: null, reserved: 1, available: 0 })).toBe('Reservadas 1 · Disponibles 0')
  })
})

describe('stockShortfallOf unitType/name', () => {
  it('parsea unitType EXTRA y el nombre real del servidor; desconocido cae a PRODUCT', () => {
    expect(stockShortfallOf([{ type: 'stock.insufficient', message: 'm', context: { pId: 'ex1', unitType: 'EXTRA', name: 'Queso extra', value: 3, limit: 1, reserved: 0, onHand: 1 } }]))
      .toEqual({ pId: 'ex1', unitType: 'EXTRA', name: 'Queso extra', requested: 3, available: 1, reserved: 0, onHand: 1, message: 'm' })
    const legacy = stockShortfallOf([{ type: 'stock.insufficient', context: { pId: 'p1', unitType: 'OTHER', name: '  ', limit: 1 } }])
    expect(legacy?.unitType).toBe('PRODUCT')
    expect(legacy?.name).toBeNull()
  })
})

describe('applyStockShortfall / adjustLineQuantity', () => {
  const cart = (): SalesState => ({
    PRODUCT: [
      { pId: 'p1', pName: 'Arepa', ProQuantity: 5, ProPrice: 51.25, unitPrice: 10.25 },
      { pId: 'p2', pName: 'Jugo', ProQuantity: 1, ProPrice: 4, unitPrice: 4 }
    ] as unknown as SalesState['PRODUCT'],
    counter: 6, totalPrice: 0, sortBy: null, itemsInCart: 0, animateType: ''
  }) as unknown as SalesState
  const shortfall = (patch: Partial<StockShortfall>): StockShortfall =>
    ({ pId: 'p1', unitType: 'PRODUCT', name: null, requested: 5, available: 2, reserved: 4, onHand: 6, message: 'x', ...patch })

  it('EXTRA: no ajusta (mismo estado, el aviso queda)', () => {
    const state = cart()
    expect(applyStockShortfall(state, shortfall({ pId: 'p1', unitType: 'EXTRA' }))).toBe(state)
    expect(applyStockShortfall(state, null)).toBe(state)
  })

  it('producto fuera del catálogo cargado: ajusta desde el carrito con su precio unitario', () => {
    const next = applyStockShortfall(cart(), shortfall({ available: 2 }))
    expect(next.PRODUCT[0]).toMatchObject({ pId: 'p1', ProQuantity: 2, ProPrice: 20.5 })
    expect(next.PRODUCT[1]).toMatchObject({ pId: 'p2', ProQuantity: 1, ProPrice: 4 })
    expect(next.counter).toBe(3)
  })

  it('sin unitPrice deriva el unitario del total de línea; línea gratis queda en 0', () => {
    const state = cart()
    state.PRODUCT = [{ pId: 'p1', ProQuantity: 3, ProPrice: 30.3 }, { pId: 'p2', ProQuantity: 4, ProPrice: 0, unitPrice: 7, free: true }] as unknown as SalesState['PRODUCT']
    expect(adjustLineQuantity(state, 'p1', 1).PRODUCT[0]).toMatchObject({ ProQuantity: 1, ProPrice: 10.1 })
    expect(adjustLineQuantity(state, 'p2', 2).PRODUCT[1]).toMatchObject({ ProQuantity: 2, ProPrice: 0 })
  })

  it('producto ausente del carrito o ya en la cantidad: no-op', () => {
    const state = cart()
    expect(applyStockShortfall(state, shortfall({ pId: 'p9' }))).toBe(state)
    expect(adjustLineQuantity(state, 'p2', 1)).toBe(state)
  })

  it('plan de "Ajustar": bloqueado no despacha ni cierra; sin línea o EXTRA no cierra; válido despacha y cierra', () => {
    const state = cart()
    expect(planStockShortfallAdjust(state, shortfall({ available: 2 }), true)).toEqual({ action: null, close: false })
    expect(planStockShortfallAdjust(state, shortfall({ pId: 'p9' }), false)).toEqual({ action: null, close: false })
    expect(planStockShortfallAdjust(state, shortfall({ unitType: 'EXTRA' }), false)).toEqual({ action: null, close: false })
    expect(planStockShortfallAdjust(state, null, false)).toEqual({ action: null, close: false })
    expect(planStockShortfallAdjust(state, shortfall({ available: 2 }), false)).toEqual({ action: { pId: 'p1', quantity: 2 }, close: true })
    expect(planStockShortfallAdjust(state, shortfall({ available: 0 }), false)).toEqual({ action: { pId: 'p1', quantity: 0 }, close: true })
  })

  it('available 0 quita la línea', () => {
    const next = applyStockShortfall(cart(), shortfall({ available: 0 }))
    expect(next.PRODUCT.map(line => line.pId)).toEqual(['p2'])
    expect(next.counter).toBe(1)
  })
})
