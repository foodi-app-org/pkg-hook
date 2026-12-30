/** @jest-environment jsdom */
import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import { act, renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'

import { useSalesTrend, type UseSalesTrendOptions } from './index'

import type { DashboardFilterInput } from '../useDashboardSummary'


type Pending = { from: string, answer: () => void, answerInvalid: () => void, answerInvalidPoint: () => void, fail: (error: unknown) => void, deny: () => void }

const point = (bucket: string, revenue: number) => ({
  __typename: 'DashboardTrendPoint', bucket, revenue, orders: 1, grossRevenue: revenue, refunds: 0, refundCount: 0, discounts: 0, taxes: 0,
  tips: 0, delivery: 0, unitsSold: 1, averageTicket: revenue, corrections: 0, correctionCount: 0, status: 'closed'
})

// The figure is the day of the period, so a payload shown for another period is detected.
const payload = (from: string) => {
  const amount = Number(from.slice(-2))
  const range = { __typename: 'DashboardRange', startAt: from, endAt: from, timezone: 'America/Bogota' }
  return {
    getDashboardSalesTrend: {
      __typename: 'DashboardSalesTrend', granularity: 'day', isPartial: false, asOf: from, range, previousRange: range,
      totalRevenue: amount, totalGrossRevenue: amount, totalRefunds: 0, totalOrders: 1, totalGrossOrders: 1, averageTicket: amount,
      currentNetAverageTicket: amount, totalDiscounts: 0, totalTaxes: 0, totalTips: 0, totalDelivery: 0, totalUnitsSold: 1, totalRefundCount: 0,
      totalCorrectedSales: 0, totalCorrections: 0, pendingRefunds: 0, cancelledOrders: 0, partiallyRefundedOrders: 0, fullyRefundedOrders: 0,
      points: [point(from, amount)], previousPoints: []
    }
  }
}

const setup = (options: UseSalesTrendOptions = {}) => {
  const pending: Pending[] = []
  const link = new ApolloLink((operation) => new Observable((observer) => {
    const from = String((operation.variables.filter as DashboardFilterInput).from)
    pending.push({
      from,
      answer: () => { observer.next({ data: payload(from) }); observer.complete() },
      answerInvalid: () => {
        const malformed = payload(from)
        malformed.getDashboardSalesTrend.totalRevenue = 0.005
        observer.next({ data: malformed }); observer.complete()
      },
      answerInvalidPoint: () => {
        const malformed = payload(from)
        malformed.getDashboardSalesTrend.points[0].grossRevenue = Number.NaN
        observer.next({ data: malformed }); observer.complete()
      },
      fail: (error) => { observer.error(error) },
      deny: () => { observer.next({ data: null, errors: [{ message: 'Sin permiso' }] } as never); observer.complete() }
    })
  }))
  const client = new ApolloClient({ link, cache: new InMemoryCache() })
  const wrapper = ({ children }: { children: ReactNode }) => createElement(ApolloProvider, { client, children })
  const hook = renderHook(({ from }: { from: string }) => useSalesTrend({ preset: 'custom', from, to: from }, options), { wrapper, initialProps: { from: '2026-12-01' } })
  const settle = async (work: () => void) => { await act(async () => { work(); await new Promise((resolve) => { setTimeout(resolve, 0) }) }) }
  const last = () => pending[pending.length - 1]
  return { ...hook, pending, settle, last }
}

const day = (index: number): string => `2026-12-${String(index).padStart(2, '0')}`

describe('useSalesTrend', () => {
  it('rejects a malformed total before it reaches the chart or breakdown and recovers on valid data', async () => {
    const { result, rerender, pending, settle, last } = setup({ keepOnConnectionError: true })
    await settle(() => pending[0].answer())
    rerender({ from: day(2) })
    await settle(() => last().answerInvalid())
    expect(result.current[0]).toBeUndefined()
    expect(result.current[1].error?.message).toMatch(/datos financieros inválidos/)
    expect(result.current[1].isStale).toBe(false)
    rerender({ from: day(3) })
    await settle(() => last().answer())
    expect(result.current[0]?.totalRevenue).toBe(3)
    expect(result.current[1].error).toBeUndefined()
  })

  it('rejects a malformed point without showing it as zero or reusing the old chart', async () => {
    const { result, rerender, pending, settle, last } = setup({ keepOnConnectionError: true })
    await settle(() => pending[0].answer())
    rerender({ from: day(2) })
    await settle(() => last().answerInvalidPoint())
    expect(result.current[0]).toBeUndefined()
    expect(result.current[1].error?.message).toMatch(/datos financieros inválidos/)
  })
  it('always ends on the last period after 20 quick changes answered in reverse order', async () => {
    const { result, rerender, pending, settle } = setup()
    await settle(() => pending[0].answer())
    for (let index = 2; index <= 21; index += 1) rerender({ from: day(index) })
    const [trend, state] = result.current
    // While it waits: the previous figures, flagged as such.
    expect([trend?.totalRevenue, state.isStale, state.refreshing]).toEqual([1, true, true])

    for (const request of [...pending].reverse()) await settle(() => request.answer())
    expect(result.current[0]?.range.startAt).toBe(day(21))
    expect(result.current[0]?.totalRevenue).toBe(21)
    expect(result.current[1].isStale).toBe(false)
  })

  it('keeps the figures, flagged as stale, when the server cannot be reached and it was asked to', async () => {
    const { result, rerender, pending, settle, last } = setup({ keepOnConnectionError: true })
    await settle(() => pending[0].answer())
    rerender({ from: day(2) })
    await settle(() => last().fail(new Error('Failed to fetch')))
    expect(result.current[0]?.totalRevenue).toBe(1)
    expect(result.current[1]).toMatchObject({ isStale: true, isOffline: true, loading: false })
  })

  it('hides the figures without that option', async () => {
    const { result, rerender, pending, settle, last } = setup()
    await settle(() => pending[0].answer())
    rerender({ from: day(2) })
    await settle(() => last().fail(new Error('Failed to fetch')))
    expect(result.current[0]).toBeUndefined()
    expect(result.current[1].error).toBeDefined()
  })

  it.each([
    ['a GraphQL refusal', (request: Pending) => request.deny()],
    ['an expired session (401)', (request: Pending) => request.fail(Object.assign(new Error('401'), { statusCode: 401 }))]
  ])('never keeps figures after %s', async (_, refuse) => {
    const { result, rerender, pending, settle, last } = setup({ keepOnConnectionError: true })
    await settle(() => pending[0].answer())
    rerender({ from: day(2) })
    await settle(() => refuse(last()))
    expect(result.current[0]).toBeUndefined()
    expect(result.current[1].error).toBeDefined()
  })

  it('does not bring refused figures back while it tries again', async () => {
    const { result, rerender, pending, settle, last } = setup({ keepOnConnectionError: true })
    await settle(() => pending[0].answer())
    rerender({ from: day(2) })
    await settle(() => last().fail(Object.assign(new Error('401'), { statusCode: 401 })))
    await settle(() => { result.current[1].refetch().catch(() => {}) })
    expect(result.current[1].loading).toBe(true)
    expect(result.current[0]).toBeUndefined()
    await settle(() => last().answer())
    expect(result.current[0]?.totalRevenue).toBe(2)
  })

  it('hides cached figures if a refresh of the same period is refused', async () => {
    const { result, pending, settle, last } = setup({ keepOnConnectionError: true })
    await settle(() => pending[0].answer())
    await settle(() => { result.current[1].refetch().catch(() => {}) })
    await settle(() => last().deny())
    expect(result.current[0]).toBeUndefined()
    expect(result.current[1].error).toBeDefined()
    await settle(() => { result.current[1].refetch().catch(() => {}) })
    expect(result.current[0]).toBeUndefined()
    await settle(() => last().answer())
    expect(result.current[0]?.totalRevenue).toBe(1)
  })

  it('does not bring refused figures back when the connection drops afterwards', async () => {
    const { result, rerender, pending, settle, last } = setup({ keepOnConnectionError: true })
    await settle(() => pending[0].answer())
    rerender({ from: day(2) })
    await settle(() => last().fail(Object.assign(new Error('401'), { statusCode: 401 })))
    rerender({ from: day(3) })
    await settle(() => last().fail(new Error('Failed to fetch')))
    expect(result.current[0]).toBeUndefined()
    rerender({ from: day(4) })
    await settle(() => last().fail(new Error('Failed to fetch')))
    expect(result.current[0]).toBeUndefined()
  })

  it('does not call a server failure a lost connection', async () => {
    const { result, pending, settle } = setup()
    await settle(() => pending[0].fail(Object.assign(new Error('500'), { statusCode: 500 })))
    expect(result.current[1].isOffline).toBe(false)
    expect(result.current[1].error).toBeDefined()
  })
})
