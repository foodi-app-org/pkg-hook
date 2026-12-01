import { expect } from '@jest/globals'
import { computeCartTotals, minor } from 'exact-cart-totals'

import { CREATE_SHOPPING_CARD_TO_USER_STORE } from '../queries'

import { auditCart } from './cart-integrity.utils'
import { calculateCashCheckout } from './cash-checkout.utils'
import { verifyCheckoutAmounts } from './checkout-readiness'
import { exactMerchandise } from './exact-merchandise'
import { withCartTaxes, type LineTaxProfile } from './line-tax.utils'

const CATALOG = [{ code: 'INC_8', family: 'INC', kind: 'PERCENT', rate: 8 }]
const ON: LineTaxProfile = { taxEnabled: true, regime: 'RESPONSABLE_IVA', defaultTaxCode: 'INC_8', pricesIncludeTax: true }
const cart = { PRODUCT: [{ pId: 'menu', unitPrice: 108000, ProPrice: 108000, ProQuantity: 1, free: false, dataExtra: [] }], discountType: 'PERCENT', discountPercent: 0, discountAmount: 0 }
const checkout = (tip: unknown, kind: 'cash' | 'non-cash' = 'non-cash', receivedText = '') =>
  calculateCashCheckout({ kind, subtotal: 108000, delivery: 0, tip, receivedText, hasItems: true })

describe('TIP-1 caso 9: venta 108.000 + propina 10.000', () => {
  it('totalProductsPrice 108.000 (sin propina), tip 10.000 y pago esperado 118.000', () => {
    const taxes = withCartTaxes(cart.PRODUCT, ON, CATALOG)
    const lineTaxes = taxes.products.map(p => p.tax)
    const audit = auditCart(cart, lineTaxes)
    expect(exactMerchandise({ ...cart, PRODUCT: taxes.products }, audit).issue).toBe('')
    expect(audit.net).toBe(108000)
    const info = checkout(10000)
    expect(info).toMatchObject({ subtotal: 108000, tip: 10000, total: 118000, payable: 118000, canSubmit: true })
    expect(verifyCheckoutAmounts(108000, 0, info, { merchandiseNet: '108000.00', posCharge: '0.00', checkoutTotal: '118000.00' }, 10000)).toBe('')
  })
  it('el motor deja la propina fuera de la base: base 100.000, INC 8.000, cobro 118.000', () => {
    const rows = [{ shoppingCartId: 'l1', priceProduct: 108000, cantProducts: 1, products: { ProPrice: 108000, dataExtra: [] }, tax: { code: 'INC_8', kind: 'PERCENT' as const, rate: 8, included: true } }]
    const totals = computeCartTotals(rows, { pricingMode: 'pos', includeExtras: true, includeLines: true, tip: 10000 })
    expect(totals.exact.taxBase).toBe('100000.00')
    expect(totals.exact.taxTotal).toBe('8000.00')
    expect(totals.exact.netTotal).toBe('108000.00')
    expect(totals.exact.payableTotal).toBe('118000.00')
  })
  it('efectivo: el cliente debe cubrir la propina', () => {
    expect(checkout(10000, 'cash', '108000')).toMatchObject({ canSubmit: false, missing: 10000 })
    expect(checkout(10000, 'cash', '120000')).toMatchObject({ canSubmit: true, change: 2000 })
  })
  it('por defecto 0: total = venta', () => {
    expect(checkout(undefined)).toMatchObject({ tip: 0, total: 108000 })
    expect(checkout('')).toMatchObject({ tip: 0, total: 108000 })
  })
  it('rechaza propina negativa o con más de 2 decimales', () => {
    expect(checkout(-1).amountsValid).toBe(false)
    expect(checkout(0.001).amountsValid).toBe(false)
    expect(checkout(10000.5)).toMatchObject({ tip: 10000.5, total: 118000.5 })
  })
  it('tope del back: propina ≤ venta, con mensaje claro', () => {
    expect(checkout(108000)).toMatchObject({ total: 216000, canSubmit: true })
    expect(checkout(108000.01)).toMatchObject({ canSubmit: false, message: 'La propina no puede superar el valor de la venta.' })
  })
  it('detecta un checkout que no incluye la propina declarada', () => {
    expect(verifyCheckoutAmounts(108000, 0, checkout(0), null, 10000)).not.toBe('')
    expect(verifyCheckoutAmounts(108000, 0, checkout(10000), { merchandiseNet: '108000.00', posCharge: '0.00', checkoutTotal: '108000.00' }, 10000)).not.toBe('')
  })
  it('la mutation envía tip como argumento propio', () => {
    const body = CREATE_SHOPPING_CARD_TO_USER_STORE.loc?.source.body ?? ''
    expect(body).toContain('$tip: Float')
    expect(body).toContain('tip: $tip')
    expect(minor(118000)).toBe(minor(108000) + minor(10000))
  })
})
