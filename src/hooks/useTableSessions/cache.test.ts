import { InMemoryCache } from '@apollo/client'

import { applySessionToFloor } from './cache'
import { TABLE_FLOOR } from './queries'

import type { FloorTable, TableSession } from './types'

const session = (overrides: Partial<TableSession> = {}): TableSession => ({
  __typename: 'TableSession', sessionId: 's1', tableId: 't1', status: 'OPEN', guests: 2, clientId: null, note: null, version: 2,
  openedBy: 'w1', assignedTo: 'w1', openedAt: '2026-11-30T10:00:00.000Z', updatedAt: '2026-11-30T10:05:00.000Z', closedBy: null, closedAt: null,
  cancelReason: null, saleId: null, saleReference: null, settledTotal: null, orderCount: 1, itemCount: 1,
  consumedTotal: '7000.00', paidTotal: '0.00', pendingTotal: '7000.00', items: [], tables: null, ...overrides
})
const table = (tableId: string, overrides: Partial<FloorTable> = {}): FloorTable => ({
  __typename: 'FloorTable', tableId, tableName: tableId, seats: 4, section: 'Salón', tableState: 1, status: 'AVAILABLE', layout: null, session: null,
  restricted: false, linkedTo: null, ...overrides
})

const setup = () => {
  const cache = new InMemoryCache({
    typePolicies: {
      FloorTable: { keyFields: ['tableId'], fields: { session: { merge: false } } },
      TableSession: { keyFields: ['sessionId'], fields: { items: { merge: false } } },
      TableSessionItem: { keyFields: ['itemId'] },
      Query: { fields: { tableFloor: { merge: false } } }
    }
  })
  cache.writeQuery({ query: TABLE_FLOOR, data: { tableFloor: [table('t1', { status: 'OCCUPIED', session: session() }), table('t2'), table('t3', { tableState: 0, status: 'INACTIVE' })] } })
  const floor = () => cache.readQuery<{ tableFloor: FloorTable[] }>({ query: TABLE_FLOOR })!.tableFloor

  return { cache, floor }
}

describe('applySessionToFloor', () => {
  it('actualiza la cuenta y el estado sin recargar el salón', () => {
    const { cache, floor } = setup()
    expect(applySessionToFloor(cache, session({ version: 3, status: 'PAYMENT_PENDING' }))).toBe(true)
    expect(floor()[0]).toMatchObject({ status: 'PAYMENT_PENDING', session: { version: 3, status: 'PAYMENT_PENDING' } })
  })

  it('ignora una versión más antigua (evento o respuesta fuera de orden)', () => {
    const { cache, floor } = setup()
    applySessionToFloor(cache, session({ version: 5, pendingTotal: '9000.00' }))
    expect(applySessionToFloor(cache, session({ version: 4, pendingTotal: '1.00' }))).toBe(false)
    expect(floor()[0].session).toMatchObject({ version: 5, pendingTotal: '9000.00' })
  })

  it('una cuenta cerrada libera la mesa', () => {
    const { cache, floor } = setup()
    applySessionToFloor(cache, session({ version: 3, status: 'CLOSED' }))
    expect(floor()[0]).toMatchObject({ status: 'AVAILABLE', session: null })
  })

  it('un traslado libera la mesa de origen y ocupa la de destino', () => {
    const { cache, floor } = setup()
    applySessionToFloor(cache, session({ version: 3, tableId: 't2' }), 't1')
    expect(floor()[0]).toMatchObject({ status: 'AVAILABLE', session: null })
    expect(floor()[1]).toMatchObject({ status: 'OCCUPIED', session: { sessionId: 's1', tableId: 't2' } })
  })

  it('una mesa inactiva sigue inactiva', () => {
    const { cache, floor } = setup()
    applySessionToFloor(cache, session({ sessionId: 's9', tableId: 't3', version: 1, status: 'CLOSED' }))
    expect(floor()[2].status).toBe('INACTIVE')
  })
})
