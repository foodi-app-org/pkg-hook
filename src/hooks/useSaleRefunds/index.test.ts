import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import { GraphQLError, print } from 'graphql'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'

import { FINANCIAL_QUERY_NAMES } from '../useFinancialIndicators/refresh'

import { GET_PENDING_SALE_REFUNDS, GET_REFUND_PREVIEW, getRefundFailure, REFUND_SIDE_QUERY_NAMES, refreshRefundSideViews, usePendingSaleRefunds, useSaleRefunds } from './index'

import type { DefaultOptions, FetchResult, Operation } from '@apollo/client'

type Hook = ReturnType<typeof useSaleRefunds>
type Handler = (operation: Operation) => FetchResult | Error

const VIEW = {
  __typename: 'SaleRefundView', id: 'r1', saleId: 's1', saleReference: 'REF-1', originalPaymentId: 'p1', cashSessionId: 'c1',
  status: 'COMPLETED', scope: 'SELECTED', amountMinor: '1000', reason: 'x', requestedBy: 'u', requestedAt: 't',
  confirmedBy: null, confirmedAt: null, paymentId: null, externalReference: null, cancelReason: null, cancelledBy: null,
  cancelledAt: null, items: []
}
const PREVIEW = {
  __typename: 'SaleRefundPreview', saleReference: 'REF-1', saleId: 's1', paymentKind: 'CASH', merchandiseNetMinor: '1000', refundableMerchandiseMinor: '1000', remainingRefundableMinor: '500', pendingRefundId: null,
  lines: [{ __typename: 'SaleRefundPreviewLine', shoppingCartId: 'c1', productName: 'A', soldQuantity: 2, alreadyReservedQuantity: 1, remainingQuantity: 1, allocatedMinor: '500', returnedQuantity: 1, pendingQuantity: 0, blockedReason: null, remainingMinor: '500', restockBlockedReason: null }]
}

/**
 * Renders the hook once (server render: no effects) with a scripted link.
 * @param handler - Answers each operation.
 * @param defaultOptions - Client defaults (the app uses errorPolicy 'all').
 * @returns Hook result, client and the operations seen.
 */
function setup (handler: Handler, defaultOptions: DefaultOptions = {}) {
  const seen: Operation[] = []
  const link = new ApolloLink(operation => new Observable(observer => {
    seen.push(operation)
    const result = handler(operation)
    if (result instanceof Error) observer.error(result)
    else { observer.next(result); observer.complete() }
  }))
  const client = new ApolloClient({ link, cache: new InMemoryCache(), defaultOptions })
  let hook: Hook | null = null
  const Probe = () => { hook = useSaleRefunds('REF-1'); return null }
  renderToString(createElement(ApolloProvider, { client }, createElement(Probe)))
  if (hook === null) throw new Error('hook not rendered')

  return { hook: hook as Hook, client, seen }
}

const names = (seen: Operation[]) => seen.map(operation => operation.operationName)
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0)) }

describe('refreshRefundSideViews', () => {
  const clientWith = (active: string[]) => ({
    getObservableQueries: jest.fn(() => new Map(active.map((queryName, index) => [String(index), { queryName }]))),
    refetchQueries: jest.fn(async () => [])
  })

  it('refetches only the active accounting/cash queries, by name', async () => {
    const client = clientWith(['CashSessions', 'GetSaleRefundAccounting', 'Other', 'CashReconciliation'])
    await refreshRefundSideViews(client as never)
    expect(client.getObservableQueries).toHaveBeenCalledWith('active')
    expect(client.refetchQueries).toHaveBeenCalledWith({ include: ['GetSaleRefundAccounting', 'CashSessions', 'CashReconciliation'] })
  })

  it('does nothing when none is active and never throws', async () => {
    const client = clientWith(['Other'])
    await refreshRefundSideViews(client as never)
    expect(client.refetchQueries).not.toHaveBeenCalled()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const failing = { getObservableQueries: () => new Map([['1', { queryName: 'CashSession' }]]), refetchQueries: jest.fn(async () => { throw new Error('offline') }) }
    await expect(refreshRefundSideViews(failing as never)).resolves.toBeUndefined()
    warn.mockRestore()
  })

  it('covers the cash and accounting queries', () => {
    expect([...REFUND_SIDE_QUERY_NAMES].sort()).toEqual([
      'CashManagementContext', 'CashMovements', 'CashReconciliation', 'CashRegisters', 'CashSession', 'CashSessions', 'CurrentCashSession',
      'GetDashboardRecentOrders', 'GetOrderAdministrative', 'GetOrderBoardColumns', 'GetOrderBoardHistory', 'GetRealtimeOrder',
      'GetRefundSettlementLedger', 'GetSaleCancellation', 'GetSaleCancellationFollowUps', 'GetSaleCancellationLedger',
      'GetSaleRefundAccounting', 'GetSaleRefundKardexAudit', 'GetSaleRefundPreview', 'GetSaleRefunds', 'SalePaymentEvidence'
    ])
  })
})

describe('useSaleRefunds operations', () => {
  it('cashOptions sends only the options variables and always goes to the network', async () => {
    const option = { __typename: 'RefundCashOption', sessionId: 's', registerId: 'r', registerName: null, eligible: false, reason: 'INSUFFICIENT', cashMinor: '900', sufficient: false, expectedBalanceMinor: '100', balanceAfterMinor: null }
    const { hook, seen } = setup(operation => operation.operationName === 'GetRefundCashOptions' ? { data: { getRefundCashOptions: [option] } } : new Error('unexpected'))
    const input = { saleReference: 'REF-1', scope: 'SELECTED' as const, items: [{ shoppingCartId: 'c1', quantity: 1, disposition: 'RESTOCK' as const }], defaultDisposition: null, cashSessionId: 'ignored' }
    await expect(hook.cashOptions(input)).resolves.toEqual([option])
    await hook.cashOptions(input)
    const calls = seen.filter(operation => operation.operationName === 'GetRefundCashOptions')
    expect(calls).toHaveLength(2)
    expect(calls[0].variables).toEqual({ saleReference: 'REF-1', scope: 'SELECTED', items: input.items, defaultDisposition: null })
  })

  it('findRefundByKey returns the recorded refund or null, never from cache', async () => {
    let answer: typeof VIEW | null = VIEW
    const { hook, seen } = setup(operation => operation.operationName === 'GetSaleRefundByKey' ? { data: { getSaleRefundByKey: answer } } : new Error('unexpected'))
    await expect(hook.findRefundByKey('k', 'REF-1')).resolves.toMatchObject({ id: 'r1' })
    answer = null
    await expect(hook.findRefundByKey('k', 'REF-1')).resolves.toBeNull()
    expect(seen.filter(operation => operation.operationName === 'GetSaleRefundByKey').map(operation => operation.variables))
      .toEqual([{ idempotencyKey: 'k', saleReference: 'REF-1' }, { idempotencyKey: 'k', saleReference: 'REF-1' }])
  })

  describe("with the app client (errorPolicy 'all')", () => {
    const app: DefaultOptions = { query: { errorPolicy: 'all' }, mutate: { errorPolicy: 'all' }, watchQuery: { errorPolicy: 'all' } }
    const rejected = (data: Record<string, null> | null) => () => ({ data, errors: [new GraphQLError('No hay existencias', { extensions: { code: 'REFUND_STOCK_MISSING' } })] })
    const base = { saleReference: 'REF-1', scope: 'FULL_REMAINING' as const }

    it.each([
      ['request', (hook: Hook) => hook.request({ ...base, reason: 'r', idempotencyKey: 'k' })],
      ['confirmExternal', (hook: Hook) => hook.confirmExternal({ idempotencyKey: 'k' } as never)],
      ['cancel', (hook: Hook) => hook.cancel({ idempotencyKey: 'k' } as never)]
    ])('%s: a rejection keeps its reason and is not an uncertain outcome', async (operation, run) => {
      const { hook } = setup(rejected(null), app)
      const thrown = await run(hook).catch((error: unknown) => error)
      expect(thrown).toMatchObject({ message: 'No hay existencias' })
      expect(getRefundFailure(thrown)).toMatchObject({ operation, code: 'REFUND_STOCK_MISSING', verifyByKey: false })
    })

    it('findRefundByKey: a server error is not "the refund was not recorded"', async () => {
      const { hook } = setup(rejected({ getSaleRefundByKey: null }), app)
      await expect(hook.findRefundByKey('k', 'REF-1')).rejects.toThrow('No hay existencias')
    })

    it.each([
      ['quote', (hook: Hook) => hook.quote(base as never)],
      ['quoteCash', (hook: Hook) => hook.quoteCash(base as never)],
      ['cashOptions', (hook: Hook) => hook.cashOptions(base as never)]
    ])('%s: shows the reason of the server', async (_name, run) => {
      const { hook } = setup(rejected(null), app)
      await expect(run(hook)).rejects.toThrow('No hay existencias')
    })
  })

  it('a successful request also refreshes the active accounting and cash views', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { hook, client } = setup(operation => {
      if (operation.operationName === 'RequestSaleRefund') return { data: { requestSaleRefund: VIEW } }
      if (operation.operationName === 'GetSaleRefundPreview') return { data: { getSaleRefundPreview: PREVIEW } }
      if (operation.operationName === 'GetSaleRefunds') return { data: { getSaleRefunds: [VIEW] } }
      return { data: {} }
    })
    const refetch = jest.spyOn(client, 'refetchQueries')
    const active = jest.spyOn(client, 'getObservableQueries').mockReturnValue(new Map([['x', { queryName: 'CashMovements' }]]) as never)
    await expect(hook.request({ saleReference: 'REF-1', scope: 'FULL_REMAINING', reason: 'r', idempotencyKey: 'k1' })).resolves.toMatchObject({ id: 'r1' })
    await flush()
    expect(active).toHaveBeenCalledWith('active')
    expect(refetch).toHaveBeenCalledWith({ include: ['CashMovements'] })
    warn.mockRestore()
  })

  it.each([
    ['REFUND_RETRYABLE', true],
    ['REFUND_QUANTITY_EXCEEDED', false]
  ])('request failing with %s: marker, refresh only when uncertain, nothing else sent', async (code, verify) => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { hook, seen } = setup(operation => {
      if (operation.operationName === 'RequestSaleRefund') return { errors: [new GraphQLError('x', { extensions: { code } })] }
      if (operation.operationName === 'GetSaleRefundPreview') return { data: { getSaleRefundPreview: PREVIEW } }
      if (operation.operationName === 'GetSaleRefunds') return { data: { getSaleRefunds: [] } }
      return { data: {} }
    })
    const before = seen.length
    const thrown = await hook.request({ saleReference: 'REF-1', scope: 'FULL_REMAINING', reason: 'r', idempotencyKey: 'same' }).catch((error: unknown) => error)
    expect(getRefundFailure(thrown)).toMatchObject({ code, operation: 'request', idempotencyKey: 'same', verifyByKey: verify })
    const after = names(seen.slice(before))
    expect(after.filter(name => name === 'RequestSaleRefund')).toHaveLength(1)
    expect(after.includes('GetSaleRefundPreview')).toBe(verify)
    expect(after.includes('GetSaleRefunds')).toBe(verify)
    warn.mockRestore()
  })

  it('the preview query asks for returned, pending and blocked state', () => {
    const printed = print(GET_REFUND_PREVIEW)
    for (const field of ['returnedQuantity', 'pendingQuantity', 'blockedReason', 'remainingMinor', 'remainingRefundableMinor', 'restockBlockedReason', 'pendingRefundId']) expect(printed).toMatch(new RegExp(`\\b${field}\\b`))
  })
})

describe('usePendingSaleRefunds (R-01)', () => {
  const PENDING = { __typename: 'PendingSaleRefund', id: 'r9', saleId: 's9', saleReference: 'T-9', amountMinor: '2142000', reason: 'Cambio', requestedBy: 'u', requestedAt: '2026-04-01T05:01:00.000Z', ageDays: 2 }
  const render = (enabled: boolean, cached: boolean) => {
    const seen: Operation[] = []
    const link = new ApolloLink(operation => new Observable(observer => { seen.push(operation); observer.next({ data: { getPendingSaleRefunds: [PENDING] } }); observer.complete() }))
    const client = new ApolloClient({ link, cache: new InMemoryCache() })
    if (cached) client.writeQuery({ query: GET_PENDING_SALE_REFUNDS, variables: { limit: 50 }, data: { getPendingSaleRefunds: [PENDING] } })
    let hook: ReturnType<typeof usePendingSaleRefunds> | null = null
    const Probe = () => { hook = usePendingSaleRefunds(50, enabled); return null }
    renderToString(createElement(ApolloProvider, { client }, createElement(Probe)))
    return { hook: hook as unknown as ReturnType<typeof usePendingSaleRefunds>, seen }
  }

  it('lists the pending refunds with amount in minor units and age', () => {
    const { hook } = render(true, true)
    expect(hook.pending).toEqual([expect.objectContaining({ saleReference: 'T-9', amountMinor: '2142000', ageDays: 2 })])
  })

  it('does not query without permission', async () => {
    const { hook, seen } = render(false, false)
    await flush()
    expect(hook.pending).toEqual([])
    expect(seen).toHaveLength(0)
  })

  it('is refreshed by every financial signal (another tab or session confirms or cancels)', () => {
    expect(FINANCIAL_QUERY_NAMES).toContain('GetPendingSaleRefunds')
    expect(print(GET_PENDING_SALE_REFUNDS)).toMatch(/getPendingSaleRefunds\(limit: \$limit\)/)
  })
})
