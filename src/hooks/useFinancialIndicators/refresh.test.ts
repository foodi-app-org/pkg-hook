import { createFinancialSignalHandler, FINANCIAL_QUERY_NAMES, refreshFinancialViews } from './refresh'

describe('financial cache refresh', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it('a burst of SALES/PAYMENTS changes triggers exactly one refresh', () => {
    const refresh = jest.fn()
    const onSignal = createFinancialSignalHandler(refresh, 300)
    onSignal({ kind: 'CHANGE', topics: ['SALES'] })
    onSignal({ kind: 'CHANGE', topics: ['PAYMENTS', 'REPORTS'] })
    onSignal({ kind: 'CHANGE', topics: ['SALES'] })
    jest.advanceTimersByTime(299)
    expect(refresh).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('ignores heartbeats, the initial READY and non-financial topics', () => {
    const refresh = jest.fn()
    const onSignal = createFinancialSignalHandler(refresh, 300)
    onSignal({ kind: 'READY', topics: ['SALES'] })
    onSignal({ kind: 'HEARTBEAT', topics: [] })
    onSignal({ kind: 'CHANGE', topics: ['SESSION', 'CATALOG'] })
    jest.runAllTimers()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('refreshes only the named financial queries, and a failure never throws', async () => {
    jest.useRealTimers()
    const client = { refetchQueries: jest.fn(async () => []) }
    await refreshFinancialViews(client as never)
    expect(client.refetchQueries).toHaveBeenCalledWith({ include: [...FINANCIAL_QUERY_NAMES] })
    expect(FINANCIAL_QUERY_NAMES).toEqual(expect.arrayContaining(['getTodaySales', 'GetSalesIndicators', 'GetFinancialActivity', 'getOneSalesStore', 'getSalesStoreBoard']))

    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const failing = { refetchQueries: jest.fn(async () => { throw new Error('offline') }) }
    await expect(refreshFinancialViews(failing as never)).resolves.toBeUndefined()
    warn.mockRestore()
  })
})
