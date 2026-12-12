import { expect } from '@jest/globals'

import { auditCart, repriceCartAfterMutation } from './cart-integrity.utils'
import { resolveCartLineTax, type LineTaxProfile } from './line-tax.utils'
import { isPricingMismatch, pricingRefreshMessage, withFreshTaxFields } from './pricing-mismatch.utils'

const CATALOG = [
  { code: 'IVA_19', family: 'IVA', kind: 'PERCENT', rate: 19 },
  { code: 'INC_8', family: 'INC', kind: 'PERCENT', rate: 8 }
]
const STORE: LineTaxProfile = { taxEnabled: true, regime: 'RESPONSABLE_IVA', defaultTaxCode: 'IVA_19', pricesIncludeTax: false }

describe('H7: recuperación ante pricing.mismatch', () => {
  it('reconoce solo el error tipado del back', () => {
    expect(isPricingMismatch([{ type: 'stock.validation' }, { type: 'pricing.mismatch' }])).toBe(true)
    expect(isPricingMismatch([{ type: 'tax.resolution' }])).toBe(false)
    expect(isPricingMismatch(null)).toBe(false)
  })

  it('reemplaza el impuesto efectivo viejo por el del catálogo fresco y el cobro se recalcula', () => {
    // El POS cargó la categoría con INC_8; el back ya resuelve IVA_19 (cambió la categoría/tienda).
    const cart = [{ pId: 'p1', ProPrice: 10000, effectiveTaxCode: 'INC_8', effectiveTaxIncluded: false }, { pId: 'p2', ProPrice: 5000 }]
    const fresh = new Map([['p1', { taxPreview: { code: 'IVA_19', included: false } }], ['p2', { taxPreview: { code: 'INC_8', included: false } }]])
    const next = withFreshTaxFields(cart, fresh).products
    expect(next.map(l => [l.effectiveTaxCode, l.effectiveTaxIncluded])).toEqual([['IVA_19', false], ['INC_8', false]])
    expect(resolveCartLineTax(next[0], STORE, CATALOG)?.code).toBe('IVA_19')
    // Pedido en espera guardado sin effective*: ahora toma la categoría (INC_8) en lugar de la tienda.
    expect(resolveCartLineTax(next[1], STORE, CATALOG)?.code).toBe('INC_8')
  })

  it('N16: producto que no llegó (error o null) conserva precio e impuesto y se avisa', () => {
    const cart = [{ pId: 'p1', pName: 'Café', unitPrice: 10000, ProPrice: 10000, ProQuantity: 1, effectiveTaxCode: 'INC_8', effectiveTaxIncluded: false }]
    const result = withFreshTaxFields(cart, new Map([['p1', null]]))
    expect(result.products).toBe(cart)
    expect(result.missing).toEqual(['p1'])
    expect(pricingRefreshMessage(result, new Map([['p1', 'Café']]))).toMatch(/No se pudo actualizar: Café; conserva el precio anterior/)
    const same = [{ pId: 'p1', unitPrice: 10000, effectiveTaxCode: 'INC_8', effectiveTaxIncluded: false }]
    expect(withFreshTaxFields(same, new Map([['p1', { ProPrice: 10000, taxPreview: { code: 'INC_8', included: false } }]])).products).toBe(same)
  })

  it('N15: precio subido en el admin → nuevo unitario, bruto = cantidad × unitario y el descuento se recalcula', () => {
    const line = { pId: 'p1', pName: 'Café', unitPrice: 10000, ProPrice: 18000, ProQuantity: 2, free: false, dataExtra: [], effectiveTaxCode: 'INC_8', effectiveTaxIncluded: false }
    const free = { pId: 'p2', pName: 'Agua', unitPrice: 3000, ProPrice: 0, ProQuantity: 1, free: true, dataExtra: [] }
    const result = withFreshTaxFields([line, free], new Map([
      ['p1', { ProPrice: 12000, taxPreview: { code: 'INC_8', included: false } }],
      ['p2', { ProPrice: 3500, taxPreview: null }]
    ]))
    expect(result.products[0]).toMatchObject({ unitPrice: 12000, ProPrice: 24000, ProQuantity: 2, effectiveTaxCode: 'INC_8' })
    expect(result.products[1]).toMatchObject({ unitPrice: 3500, ProPrice: 0, free: true })
    expect(result.priceChanges).toEqual([{ pId: 'p1', pName: 'Café', from: 10000, to: 12000 }, { pId: 'p2', pName: 'Agua', from: 3000, to: 3500 }])
    expect(pricingRefreshMessage(result, new Map())).toMatch(/El precio de Café cambió de 10000 a 12000/)
    // Descuento global 10% vigente: se reaplica sobre 24.000 → 21.600 (cantidad y gratis intactos).
    const repriced = repriceCartAfterMutation({ PRODUCT: result.products, discountType: 'PERCENT', discountPercent: 10, discountAmount: 2000 })
    expect((repriced.PRODUCT as Array<{ ProPrice: number }>)[0].ProPrice).toBe(21600)
    expect(auditCart(repriced).net).toBe(21600)
  })
})
