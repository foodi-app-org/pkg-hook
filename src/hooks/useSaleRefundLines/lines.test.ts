import { buildSaleRefundLines } from './lines'

import type { RefundableSaleSnapshot } from './lines'
import type { RefundPreview, RefundPreviewLine } from '../useSaleRefunds'

const cart = (shoppingCartId: string | null, cantProducts = 2) => ({
  shoppingCartId, cantProducts, priceProduct: '10.00', products: { pId: 'p1', pName: `Prod ${shoppingCartId ?? 'x'}`, pCode: 'C1' }
})
const previewLine = (shoppingCartId: string, over: Partial<RefundPreviewLine> = {}): RefundPreviewLine => ({
  shoppingCartId, productName: 'P', soldQuantity: 2, alreadyReservedQuantity: 0, remainingQuantity: 2,
  allocatedMinor: '2000', returnedQuantity: 0, pendingQuantity: 0, blockedReason: null, remainingMinor: '2000', restockBlockedReason: null, ...over
})
const preview = (lines: RefundPreviewLine[], saleReference = 'REF-1'): RefundPreview => ({
  saleReference, saleId: 's1', paymentKind: 'CASH', merchandiseNetMinor: '4000', refundableMerchandiseMinor: '4000', remainingRefundableMinor: '3000', pendingRefundId: null, lines
})
const verifiedFinancials = {
  source: 'persisted', valid: true, breakdownVerified: true, currency: 'COP', exact: {},
  calculated: { lines: [{ id: 'c1', quantity: 2, free: false, netTotal: 18, productNet: 18 }] }
}
const sale = (over: Partial<RefundableSaleSnapshot> = {}): RefundableSaleSnapshot => ({
  pCodeRef: 'REF-1', shoppingCarts: [cart('c1'), cart('c2')], financials: null, ...over
})

describe('buildSaleRefundLines', () => {
  it('crosses each cart with its preview line', () => {
    const result = buildSaleRefundLines(' REF-1 ', sale(), preview([
      // Partially returned: the original base stays 2000, only 1000 is still refundable.
      previewLine('c1', { returnedQuantity: 1, remainingQuantity: 1, alreadyReservedQuantity: 1, remainingMinor: '1000' }),
      previewLine('c2', { pendingQuantity: 2, remainingQuantity: 0, alreadyReservedQuantity: 2, remainingMinor: '0' })
    ]))
    expect(result.products.map(product => product.id)).toEqual(['c1', 'c2'])
    expect(result.lines.c1).toEqual({ shoppingCartId: 'c1', soldQuantity: 2, returnedQuantity: 1, pendingQuantity: 0, remainingQuantity: 1, refundableMinor: '1000' })
    expect(result.lines.c2).toMatchObject({ pendingQuantity: 2, remainingQuantity: 0, blockedReason: 'PENDING_REFUND' })
    expect(result.summary).toEqual({ remainingRefundableMinor: '3000', originalRefundableMinor: '4000', pendingRefundId: null })
  })

  it('exposes the pending refund that blocks the whole sale', () => {
    const result = buildSaleRefundLines('REF-1', sale(), { ...preview([previewLine('c1'), previewLine('c2')]), pendingRefundId: 'r-pend' })
    expect(result.summary?.pendingRefundId).toBe('r-pend')
  })

  it('restock flag disables RESTOCK with a hint; without flag nothing is restricted', () => {
    const result = buildSaleRefundLines('REF-1', sale(), preview([
      previewLine('c1', { restockBlockedReason: 'STOCK_MISSING' }),
      previewLine('c2', { restockBlockedReason: 'STOCK_UNMANAGED' })
    ]))
    expect(result.lines.c1).toMatchObject({
      restockBlockedReason: 'STOCK_MISSING',
      disabledDispositions: ['RESTOCK'],
      dispositionHint: 'Este producto no está en el inventario de este comercio: no se puede reintegrar. Elige otro destino para devolver el dinero.'
    })
    expect(result.lines.c2).toMatchObject({
      restockBlockedReason: 'STOCK_UNMANAGED',
      disabledDispositions: ['RESTOCK'],
      dispositionHint: 'Este producto no controla inventario: no se puede reintegrar. Elige otro destino.'
    })
    expect(result.lines.c1.blockedReason).toBeUndefined()
    const plain = buildSaleRefundLines('REF-1', sale(), preview([previewLine('c1')])).lines.c1
    for (const key of ['restockBlockedReason', 'disabledDispositions', 'dispositionHint']) expect(plain).not.toHaveProperty(key)
  })

  it('backend reason wins; otherwise derived NO_REMAINING / PENDING_REFUND', () => {
    const result = buildSaleRefundLines('REF-1', sale(), preview([
      previewLine('c1', { remainingQuantity: 0, returnedQuantity: 2 }),
      previewLine('c2', { remainingQuantity: 1, blockedReason: 'PENDING_REFUND' })
    ]))
    expect(result.lines.c1.blockedReason).toBe('NO_REMAINING')
    expect(result.lines.c2.blockedReason).toBe('PENDING_REFUND')
  })

  it('UNMATCHED_LINE: missing preview line, synthetic id, count mismatch, duplicated ids', () => {
    const missing = buildSaleRefundLines('REF-1', sale(), preview([previewLine('c1')]))
    expect(missing.lines.c2).toEqual({ shoppingCartId: 'c2', soldQuantity: 2, returnedQuantity: 0, pendingQuantity: 0, remainingQuantity: 0, blockedReason: 'UNMATCHED_LINE' })
    expect(missing.lines.c1.blockedReason).toBeUndefined()

    const synthetic = buildSaleRefundLines('REF-1', sale({ shoppingCarts: [cart(null)] }), preview([previewLine('recorded-line-0')]))
    expect(synthetic.lines['recorded-line-0'].blockedReason).toBe('UNMATCHED_LINE')

    const mismatch = buildSaleRefundLines('REF-1', sale({ shoppingCarts: [cart('c1', 3)] }), preview([previewLine('c1')]))
    expect(mismatch.lines.c1).toMatchObject({ blockedReason: 'UNMATCHED_LINE', soldQuantity: 3 })
    expect(mismatch.lines.c1).not.toHaveProperty('refundableMinor')

    const duplicatedPreview = buildSaleRefundLines('REF-1', sale({ shoppingCarts: [cart('c1')] }), preview([previewLine('c1'), previewLine('c1')]))
    expect(duplicatedPreview.lines.c1.blockedReason).toBe('UNMATCHED_LINE')

    const duplicatedCart = buildSaleRefundLines('REF-1', sale({ shoppingCarts: [cart('c1'), cart('c1')] }), preview([previewLine('c1')]))
    expect(duplicatedCart.lines.c1.blockedReason).toBe('UNMATCHED_LINE')
  })

  it('discards a sale or preview of another reference', () => {
    const empty = { products: [], lines: {}, summary: null }
    expect(buildSaleRefundLines('REF-1', sale({ pCodeRef: 'REF-2' }), preview([previewLine('c1')]))).toEqual(empty)
    expect(buildSaleRefundLines('', sale(), preview([]))).toEqual(empty)
    expect(buildSaleRefundLines('REF-1', null, null)).toEqual(empty)
    const otherPreview = buildSaleRefundLines('REF-1', sale(), preview([previewLine('c1')], 'REF-2'))
    expect(otherPreview.products).toHaveLength(2)
    expect(otherPreview.lines).toEqual({})
    expect(otherPreview.summary).toBeNull()
  })

  it('uses the verified breakdown only when financials are verified', () => {
    const verified = buildSaleRefundLines('REF-1', sale({ financials: verifiedFinancials }), null)
    expect(verified.products[0].verified).toBe(true)
    expect(verified.products[1].verified).toBe(false)
    const unverified = buildSaleRefundLines('REF-1', sale({ financials: { ...verifiedFinancials, breakdownVerified: false } }), null)
    expect(unverified.products.every(product => !product.verified)).toBe(true)
  })
})
