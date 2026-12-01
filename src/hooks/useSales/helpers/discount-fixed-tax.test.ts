import { expect } from '@jest/globals'

import { applyDiscountToCart, TypeDiscount } from './apply-discount-to-cart.utils'
import { auditCart } from './cart-integrity.utils'
import { exactMerchandise } from './exact-merchandise'
import { withCartTaxes, type LineTaxProfile } from './line-tax.utils'

const CATALOG = [
  { code: 'IVA_19', family: 'IVA', kind: 'PERCENT', rate: 19 },
  { code: 'INC_BOLSA', family: 'INC', kind: 'PER_UNIT', rate: null, amountPerUnit: 73 }
]
const ON: LineTaxProfile = { taxEnabled: true, regime: 'RESPONSABLE_IVA', defaultTaxCode: null, pricesIncludeTax: true }
const line = (pId: string, price: number, taxCode: string) => ({ pId, unitPrice: price, ProPrice: price, ProQuantity: 1, free: false, dataExtra: [], taxCode })
const cart = { PRODUCT: [line('p', 1000, 'IVA_19'), line('bolsa', 73, 'INC_BOLSA')], discountType: 'PERCENT', discountPercent: 0, discountAmount: 0 }

describe('DSC-3 corregido: mismo cálculo que el motor', () => {
  const taxesOf = (products: unknown[]) => withCartTaxes(products as Array<Record<string, unknown>>, ON, CATALOG).products.map(p => p.tax)
  const run = (percent: number) => {
    const lineTaxes = taxesOf(cart.PRODUCT)
    const state = applyDiscountToCart(cart, { type: TypeDiscount.PERCENT, value: percent }, undefined, lineTaxes)
    const audit = auditCart(state, lineTaxes)
    const exact = exactMerchandise({ ...state, PRODUCT: withCartTaxes(state.PRODUCT, ON, CATALOG).products }, audit)
    return { state, audit, exact }
  }
  it('10 %: elegible 1.000, descuento 100, bolsa intacta 73, neto 973', () => {
    const { state, audit, exact } = run(10)
    expect(exact.issue).toBe('')
    expect(audit.valid).toBe(true)
    expect(audit.discountable).toBe(1000)
    expect(exact.totals?.exact.discountableSubtotal).toBe('1000.00')
    expect(audit.discount).toBe(100)
    expect(state.PRODUCT.map((p: { ProPrice: number }) => p.ProPrice)).toEqual([900, 73])
    expect(audit.net).toBe(973)
    expect(exact.totals?.exact.taxIncluded).toBe('216.70')
  })
  it('100 %: solo queda la bolsa (73)', () => {
    const { state, audit, exact } = run(100)
    expect(exact.issue).toBe('')
    expect(audit.discount).toBe(1000)
    expect(state.PRODUCT.map((p: { ProPrice: number }) => p.ProPrice)).toEqual([0, 73])
    expect(audit.net).toBe(73)
  })
  it('sin impuestos (lineTaxes ausente): la bolsa sigue siendo descontable como hoy', () => {
    const state = applyDiscountToCart(cart, { type: TypeDiscount.PERCENT, value: 10 })
    expect(auditCart(state).discountable).toBe(1073)
  })
})
