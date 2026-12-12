import { EXTRA_INPUT_FIELDS, toExtraInput, toOptionalInput, toSaleLineInput } from './extra-input.utils'
import { tableSessionToCart } from './table-session-cart.utils'

describe('toOptionalInput', () => {
  it('keeps only ExtProductFoodOptionalInput / SubOptionalInput fields', () => {
    const group = {
      pId: 'p1', opExPid: 'o1', OptionalProName: 'Salsas', required: 0, numbersOptionalOnly: 2,
      __typename: 'ExtProductFoodOptional', selectionMode: 'X',
      ExtProductFoodsSubOptionalAll: [{ opSubExPid: 's1', OptionalSubProName: 'BBQ', check: true, availableStock: 3, __typename: 'Sub' }]
    }
    expect(toOptionalInput(group)).toEqual({
      pId: 'p1', opExPid: 'o1', OptionalProName: 'Salsas', required: 0, numbersOptionalOnly: 2,
      ExtProductFoodsSubOptionalAll: [{ opSubExPid: 's1', OptionalSubProName: 'BBQ', check: true }]
    })
  })
})

describe('toExtraInput', () => {
  it('drops catalog-only fields that ExtProductFoodInput rejects (sale was blocked)', () => {
    const cartExtra = {
      pId: 'p1', exPid: 'e1', exState: 1, extraName: 'Cocacola', extraPrice: 7000,
      manageStock: true, stock: 6, reservedStock: 0, availableStock: 6, state: null,
      createdAt: '2026-12-01', updatedAt: '2026-12-01', quantity: 1, newExtraPrice: 7000,
      originalNewExtraPrice: 7000, __typename: 'ExtProductFood'
    }
    expect(toExtraInput(cartExtra)).toEqual({
      pId: 'p1', exPid: 'e1', exState: 1, extraName: 'Cocacola', extraPrice: 7000,
      manageStock: true, stock: 6, state: null, createdAt: '2026-12-01',
      updatedAt: '2026-12-01', quantity: 1, newExtraPrice: 7000
    })
  })

  it('never emits a key outside the input contract', () => {
    const out = toExtraInput({ foo: 1, reservedStock: 2, availableStock: 3, quantity: 1 })
    expect(Object.keys(out).every(k => (EXTRA_INPUT_FIELDS as readonly string[]).includes(k))).toBe(true)
    expect(out).toEqual({ quantity: 1 })
  })
})

describe('D-13 toSaleLineInput', () => {
  it('el flag local unclassifiedTax (y el resto del estado del carrito) no sale en el input de registerSalesStore', () => {
    const [line] = tableSessionToCart([{ itemId: 'i1', pId: 'p1', productName: 'Pan', quantity: 2, unitPrice: '1000.00', status: 'ACTIVE', product: { taxCode: null, priceIncludesTax: null, taxPreview: { code: 'NO_GRAVADO', included: true, source: 'UNCLASSIFIED' } } }] as never)
    expect(line).toMatchObject({ unclassifiedTax: true, effectiveTaxCode: 'NO_GRAVADO' })
    const input = toSaleLineInput({ ...line, dataExtra: [{ pId: 'p1', exPid: 'e1', quantity: 0 }] } as never)
    expect(Object.keys(input).sort()).toEqual(['ProPrice', 'cantProducts', 'comments', 'dataExtra', 'dataOptional', 'free', 'pId'])
    expect(input).toEqual({ pId: 'p1', cantProducts: 2, comments: '', dataExtra: [], dataOptional: [], ProPrice: line.ProPrice, free: false })
  })
})
