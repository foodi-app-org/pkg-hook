import { expect } from '@jest/globals'

import { isPendingSaleClosed, PENDING_SALE_CLOSED_MESSAGE } from './pending-sale-closed.utils'

describe('orden en espera cerrada en otro dispositivo', () => {
  it('NOT_FOUND y CLOSED desvinculan la orden; otros rechazos no', () => {
    expect(isPendingSaleClosed([{ type: 'pendingSale.NOT_FOUND' }])).toBe(true)
    expect(isPendingSaleClosed([{ type: 'stock.insufficient' }, { type: 'pendingSale.CLOSED' }])).toBe(true)
    expect(isPendingSaleClosed([{ type: 'stock.insufficient' }])).toBe(false)
    expect(isPendingSaleClosed(null)).toBe(false)
  })
  it('el reintento se arma sin pendingSaleId una vez desvinculada (mismo spread que useSales)', () => {
    let activePendingOrderId: string | null = 'order_1'
    if (isPendingSaleClosed([{ type: 'pendingSale.CLOSED' }])) activePendingOrderId = null
    const variables = { pCodeRef: 'X', ...(activePendingOrderId ? { pendingSaleId: activePendingOrderId } : {}) }
    expect(variables).not.toHaveProperty('pendingSaleId')
    expect(PENDING_SALE_CLOSED_MESSAGE).toBe('La orden en espera ya no está activa; puedes cobrar el carrito como venta nueva')
  })
})
