import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import { GraphQLError, print } from 'graphql'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'

import { GET_REFUND_PREVIEW, getRefundFailure, REFUND_SIDE_QUERY_NAMES, refreshRefundSideViews, useSaleRefunds } from './index'

import type { FetchResult, Operation } from '@apollo/client'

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
 * @returns Hook result, client and the operations seen.
 */
function setup (handler: Handler) {
  const seen: Operation[] = []
  const link = new ApolloLink(operation => new Observable(observer => {
    seen.push(operation)
    const result = handler(operation)
    if (result instanceof Error) observer.error(result)
    else { observer.next(result); observer.complete() }
  }))
  const client = new ApolloClient({ link, cache: new InMemoryCache() })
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
