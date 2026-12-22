import { expect } from '@jest/globals'

import { linkAfterRejection, pendingIssueBlock, pendingIssueOf, type PendingLink, pendingSaveBlock, readPendingLink } from './pending-link.utils'
import { buildSaleVariables } from './sale-submission.utils'

const link: PendingLink = { orderId: 'order_1', version: 3, issue: null }
const charged = [{ type: 'pendingSale.ALREADY_CHARGED', message: 'La orden ESP-1 ya se cobró con la venta T-9: no se registró otra venta.', context: { key: 'saleReference', label: 'T-9' } }]

describe('orden en espera vinculada al carrito', () => {
  it('ya cobrada: sigue vinculada y bloqueada con la referencia de la venta; cobrar o guardar otra vez no procede', () => {
    const result = linkAfterRejection(link, charged)
    expect(result.link).toEqual({ ...link, issue: { kind: 'CHARGED', message: charged[0].message, saleReference: 'T-9' } })
    const issue = pendingIssueOf(result.link, undefined)
    expect(pendingIssueBlock(issue)?.description).toContain('T-9')
    expect(pendingSaveBlock(result.link, issue, true)).toEqual(pendingIssueBlock(issue))
  })

  it('cambiada en otro equipo: bloquea por rechazo del servidor y también en cuanto la lista trae una versión mayor', () => {
    expect(linkAfterRejection(link, [{ type: 'pendingSale.CONFLICT', message: 'Cambió' }]).link?.issue).toEqual({ kind: 'CHANGED', message: 'Cambió', saleReference: null })
    expect(pendingIssueOf(link, { version: 3 })).toBeNull()
    expect(pendingIssueOf(link, undefined)).toBeNull()
    expect(pendingIssueOf(link, { version: 4 })?.kind).toBe('CHANGED')
  })

  it('cancelada o borrada: se desvincula para cobrar como venta nueva; otro rechazo no toca el vínculo', () => {
    for (const type of ['pendingSale.CLOSED', 'pendingSale.NOT_FOUND']) {
      const result = linkAfterRejection(link, [{ type }])
      expect(result.link).toBeNull()
      expect(result.message).toContain('venta nueva')
    }
    expect(linkAfterRejection(link, [{ type: 'stock.insufficient', message: 'x' }])).toEqual({ link, message: null })
  })

  it('no guarda como orden nueva un carrito cuya orden ya no está en curso; sin vínculo sí guarda', () => {
    expect(pendingSaveBlock(link, null, false)?.description).toContain('no duplicarla')
    expect(pendingSaveBlock(link, null, true)).toBeNull()
    expect(pendingSaveBlock(null, null, false)).toBeNull()
    expect(pendingIssueBlock(null)).toBeNull()
  })

  it('el vínculo y su bloqueo sobreviven a una recarga; un dato ilegible no vincula', () => {
    const reload = (pendingLink: unknown): unknown => JSON.parse(JSON.stringify({ PRODUCT: [], pendingLink }))
    const draft: PendingLink = { ...link, ticket: 'ESP-9', storeId: 's1' }
    const blocked = linkAfterRejection(link, charged).link
    expect(readPendingLink(reload(blocked))).toEqual(blocked)
    expect(readPendingLink(reload(draft))).toEqual(draft)
    expect(readPendingLink(reload(null))).toBeNull()
    expect(readPendingLink(null)).toBeNull()
    expect(readPendingLink([])).toBeNull()
    expect(readPendingLink(reload({ orderId: 7 }))).toBeNull()
  })

  it('la venta viaja con la versión leída; sin orden vinculada no la envía', () => {
    const base = { input: [], cliId: null, code: 'T-1', tableId: null, change: 0, delivery: 0, tip: 0, deliveryCheckout: null, payId: 'p', shoppingCartRefCode: 'c', discountType: 'PERCENT', discountValue: 0, totalProductsPrice: 1 }
    expect(buildSaleVariables({ ...base, pendingOrderId: 'order_1', pendingOrderVersion: 3 })).toMatchObject({ pendingSaleId: 'order_1', expectedPendingSaleVersion: 3 })
    expect(buildSaleVariables({ ...base, pendingOrderId: 'order_1' })).not.toHaveProperty('expectedPendingSaleVersion')
    expect(buildSaleVariables({ ...base, pendingOrderId: null, pendingOrderVersion: 3 })).not.toHaveProperty('expectedPendingSaleVersion')
  })
})
