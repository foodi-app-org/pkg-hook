import { cartLinePriceIssue, exactLineAmount } from './index'

// R9.09 (MON-3): precio × cantidad con el motor, no float.
describe('exactLineAmount (R9.09)', () => {
  it('3 × 33,33 = 99,99 y 3 × 0,1 = 0,3 exactos', () => {
    expect(1.1 * 3).not.toBe(3.3)
    expect(exactLineAmount(1.1, 3)).toBe(3.3)
    expect(exactLineAmount(33.33, 3)).toBe(99.99)
    expect(0.1 * 3).not.toBe(0.3)
    expect(exactLineAmount('0.1', 3)).toBe(0.3)
  })

  it('HALF_UP al centavo; entradas inválidas (texto, negativo, Infinity, cantidad fraccionaria) dan null, no NaN', () => {
    expect(exactLineAmount(0.125, 1)).toBe(0.13)
    expect(exactLineAmount(1000, 0)).toBe(0)
    for (const bad of ['abc', -10, Infinity, Number.NaN, '1,000']) expect(exactLineAmount(bad, 2)).toBeNull()
    expect(exactLineAmount(10, 1.5)).toBeNull()
    expect(exactLineAmount(10, -1)).toBeNull()
  })

  it('H11: cartLinePriceIssue nombra el producto o el adicional inválido en vez de tratarlo como 0', () => {
    expect(cartLinePriceIssue({ name: 'Arepa', price: Infinity, quantity: 2 })).toBe('El precio de "Arepa" no es válido.')
    expect(cartLinePriceIssue({ name: 'Arepa', price: -100, quantity: 1 })).toBe('El precio de "Arepa" no es válido.')
    expect(cartLinePriceIssue({ name: 'Arepa', price: 1000, quantity: 2, extras: [{ extraName: 'Queso', extraPrice: 'abc', quantity: 1 }] }))
      .toBe('El precio del adicional "Queso" no es válido.')
    expect(cartLinePriceIssue({ name: 'Arepa', price: '33.33', quantity: 3, extras: [{ extraName: 'Queso', extraPrice: 0.1, quantity: 3 }] })).toBe('')
    expect(cartLinePriceIssue({ name: 'Arepa', price: null, quantity: 1 })).toBe('')
  })
})
