import { expect } from '@jest/globals'
import { minor, moneyNumber } from 'exact-cart-totals'

import { applyDiscountToCart } from './apply-discount-to-cart.utils'
import { auditCart } from './cart-integrity.utils'
import { exactMerchandise, exactTaxAddedMinor } from './exact-merchandise'
import { withCartTaxes, type LineTaxProfile } from './line-tax.utils'

/**
 * RED TEAM 03 — bolsa (INC_BOLSA 73/u) en el front (resolveCartLineTax + motor) contra los valores que el back
 * persistió en rt03-tax-matrix.integration.test.ts (front-back-server). Oráculo escrito a mano.
 */
const CATALOG = [
  { code: 'IVA_19', family: 'IVA', kind: 'PERCENT', rate: 19 },
  { code: 'INC_8', family: 'INC', kind: 'PERCENT', rate: 8 },
  { code: 'NO_GRAVADO', family: 'NONE', kind: 'PERCENT', rate: 0 },
  { code: 'INC_BOLSA', family: 'INC', kind: 'PER_UNIT', rate: null, amountPerUnit: 73 }
]
const ON: LineTaxProfile = { taxEnabled: true, regime: 'RESPONSABLE_IVA', defaultTaxCode: 'IVA_19', pricesIncludeTax: true }
const line = (id: string, price: number, taxCode: string, extra: { ProQuantity?: number, free?: boolean } = {}) => {
  const q = extra.ProQuantity ?? 1
  return { pId: id, unitPrice: price, ProPrice: extra.free ? 0 : price * q, ProQuantity: q, free: extra.free ?? false, dataExtra: [], taxCode, priceIncludesTax: true }
}

const front = (raw: { PRODUCT: unknown[]; discountType?: string; discountPercent?: number; discountAmount?: number }) => {
  // Igual que useSales: el descuento global se aplica al carrito con los impuestos de cada línea (protege la bolsa).
  const lineTaxes = withCartTaxes(raw.PRODUCT as Array<Record<string, unknown>>, ON, CATALOG).products.map(p => (p as { tax?: never }).tax ?? null)
  const type = raw.discountType
  const state = type ? applyDiscountToCart({ PRODUCT: raw.PRODUCT }, { type, value: type === 'AMOUNT' ? raw.discountAmount : raw.discountPercent }, undefined, lineTaxes) : raw
  const audit = auditCart(state, lineTaxes)
  const taxes = withCartTaxes(state.PRODUCT as Array<Record<string, unknown>>, ON, CATALOG)
  expect(taxes.issue).toBe('')
  const exact = exactMerchandise({ ...state, PRODUCT: taxes.products }, audit)
  if (!exact.totals) throw new Error(`issue: ${exact.issue} ${JSON.stringify(audit.issues)}`)
  const added = exactTaxAddedMinor(exact.totals)
  const sent = added > BigInt(0) ? moneyNumber(minor(audit.net) + added) : audit.net
  const summary = (exact.totals as unknown as { taxSummary?: Array<{ code: string, base: number, tax: number }> }).taxSummary ?? []
  return { sent, issue: exact.issue, rows: summary.map(r => [r.code, r.base, r.tax]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))) }
}

describe('RT-03 bolsa: front = back', () => {
  it('3 bolsas incluidas a 100 → 300; INC_BOLSA 81 / 219 (back B1)', () => {
    expect(front({ PRODUCT: [line('bag', 100, 'INC_BOLSA', { ProQuantity: 3 })] })).toMatchObject({ sent: 300, rows: [['INC_BOLSA', 81, 219]] })
  })
  it('IVA19 11.900 + bolsa 100, 10 % → 10.807,30; bolsa 24,30 / 73 (back B3)', () => {
    expect(front({ PRODUCT: [line('iva', 11900, 'IVA_19'), line('bag', 100, 'INC_BOLSA')], discountType: 'PERCENT', discountPercent: 10 }))
      .toMatchObject({ sent: 10807.3, rows: [['INC_BOLSA', 24.3, 73], ['IVA_19', 9000, 1710]] })
  })
  it('descuento 100 % → 73 (back B4)', () => {
    expect(front({ PRODUCT: [line('iva', 11900, 'IVA_19'), line('bag', 100, 'INC_BOLSA')], discountType: 'PERCENT', discountPercent: 100 }))
      .toMatchObject({ sent: 73, rows: [['INC_BOLSA', 0, 73], ['IVA_19', 0, 0]] })
  })
  it('descuento fijo 1.000 → 11.000; bolsa conserva 73 (back B5)', () => {
    const r = front({ PRODUCT: [line('iva', 11900, 'IVA_19'), line('bag', 100, 'INC_BOLSA')], discountType: 'AMOUNT', discountAmount: 1000 })
    expect(r.sent).toBe(11000)
    expect(r.rows.find(x => x[0] === 'INC_BOLSA')?.[2]).toBe(73)
  })
  it('RT-03-02 (D-14, front): bolsa en cortesía → cliente 0, INC 73 a cargo del comercio (mismo motor que el back B7B)', () => {
    const r = front({ PRODUCT: [line('bag', 100, 'INC_BOLSA', { free: true }), line('iva', 1000, 'IVA_19')] })
    expect(r).toMatchObject({ sent: 1000, rows: [['INC_BOLSA', 0, 73], ['IVA_19', 840.34, 159.66]] })
    const two = front({ PRODUCT: [line('bag', 100, 'INC_BOLSA', { free: true, ProQuantity: 2 })] })
    expect(two).toMatchObject({ sent: 0, rows: [['INC_BOLSA', 0, 146]] })
  })
})
