import { cartLinesTotal, settledExtrasTotal } from './money-minor.utils'

// R9.09 (MON-3): valores que con float acumulado no daban el centavo exacto.
describe('cartLinesTotal / settledExtrasTotal (R9.09)', () => {
  it('0,1 + 0,2 = 0,3 exacto', () => {
    expect(0.1 + 0.2).not.toBe(0.3)
    expect(cartLinesTotal([{ ProPrice: 0.1, totalExtra: 0 }, { ProPrice: 0.2, totalExtra: 0 }]).total).toBe(0.3)
  })

  it('3 × 33,33 = 99,99 exacto y extras sumados en centavos', () => {
    expect(1.1 + 1.1 + 1.1).not.toBe(3.3)
    expect(cartLinesTotal([{ ProPrice: 1.1 }, { ProPrice: 1.1 }, { ProPrice: 1.1 }]).total).toBe(3.3)
    expect(cartLinesTotal([{ ProPrice: 33.33 }, { ProPrice: 33.33 }, { ProPrice: 33.33 }]).total).toBe(99.99)
    expect(settledExtrasTotal([33.33, '33.33', 33.33])).toBe(99.99)
    expect(cartLinesTotal([{ ProPrice: 1000.1, totalExtra: settledExtrasTotal([0.1, 0.2]) }]).total).toBe(1000.4)
  })

  it('vacío cuenta 0 y extras no numéricos se ignoran', () => {
    expect(cartLinesTotal([])).toEqual({ total: 0, issue: '' })
    expect(cartLinesTotal([{ ProPrice: null, totalExtra: undefined }, { ProPrice: '', totalExtra: 5 }])).toEqual({ total: 5, issue: '' })
    expect(settledExtrasTotal(['x', null, 0.333, 1.5])).toBe(1.5)
  })

  it('H5: precio no numérico, negativo o no finito bloquea con el nombre del producto, nunca NaN', () => {
    const names = new Map([['p1', 'Arepa'], ['p2', 'Jugo']])
    for (const bad of ['abc', -1, Infinity, Number.NaN, '1,000']) {
      const result = cartLinesTotal([{ pId: 'p1', ProPrice: 1000 }, { pId: 'p2', ProPrice: bad }], names)
      expect(result.total).toBe(0)
      expect(result.issue).toBe('El precio de "Jugo" no es válido. Corrígelo o quítalo antes de cobrar.')
    }
    expect(cartLinesTotal([{ pId: 'p9', ProPrice: 10, totalExtra: -5 }]).issue).toContain('"p9"')
  })

  it('H11: un extra descartado por settledExtrasTotal (negativo, 3 decimales, texto) bloquea con su nombre', () => {
    for (const bad of [-500, 0.333, 'abc', Infinity]) {
      const line = { pId: 'p1', ProPrice: 1000, dataExtra: [{ extraName: 'Queso', newExtraPrice: 500 }, { extraName: 'Tocineta', newExtraPrice: bad }] }
      expect(settledExtrasTotal(line.dataExtra.map(extra => extra.newExtraPrice))).toBe(500)
      expect(cartLinesTotal([{ ...line, totalExtra: 500 }])).toEqual({
        total: 0, issue: 'El precio del adicional "Tocineta" no es válido. Corrígelo o quítalo antes de cobrar.'
      })
    }
    // Extras sin precio (no seleccionados) y válidos no bloquean.
    expect(cartLinesTotal([{ pId: 'p1', ProPrice: 1000, totalExtra: 0.3, dataExtra: [{ newExtraPrice: null }, { newExtraPrice: '' }, { newExtraPrice: 0.1 }, { newExtraPrice: '0.2' }] }]))
      .toEqual({ total: 1000.3, issue: '' })
  })
})
