import fs from 'node:fs'
import path from 'node:path'

import { createFinancialSignalHandler, FINANCIAL_QUERY_NAMES, refreshFinancialViews } from './refresh'

const HOOKS = path.resolve(__dirname, '..')
const operationsIn = (file: string): string[] =>
  [...fs.readFileSync(path.join(HOOKS, file), 'utf8').matchAll(/\bquery\s+([A-Za-z_]\w*)\s*[({]/g)].map(match => match[1])
const allOperations = (): Set<string> => {
  const found = new Set<string>()
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(ts|tsx|js)$/.test(entry.name) && !/\.test\./.test(entry.name)) operationsIn(path.relative(HOOKS, full)).forEach(name => found.add(name))
    }
  }
  walk(HOOKS)
  return found
}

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

  it('a journal posting (ACCOUNTING) refreshes too: purchases, supplier payments and credit notes post no SALES signal', () => {
    const refresh = jest.fn()
    const onSignal = createFinancialSignalHandler(refresh, 300)
    onSignal({ kind: 'CHANGE', topics: ['ACCOUNTING'] })
    jest.advanceTimersByTime(300)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('a READY after the initial one (reconnection) refreshes: changes made while disconnected were not signalled', () => {
    const refresh = jest.fn()
    const onSignal = createFinancialSignalHandler(refresh, 300)
    onSignal({ kind: 'READY', topics: [] })
    jest.runAllTimers()
    expect(refresh).not.toHaveBeenCalled()
    onSignal({ kind: 'READY', topics: [] })
    jest.advanceTimersByTime(300)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('covers every query of the dashboard, accounting and purchase views (names drift when a hook renames its operation)', () => {
    const covered: Record<string, readonly string[]> = {
      'useSalesTrend/index.ts': [],
      'useDashboardProfitability/index.ts': [],
      'useSalesByCategory/index.ts': [],
      'useTopProducts/index.ts': [],
      'useRecentOrders/index.ts': [],
      'useDashboardSummary/index.ts': [],
      'useFinancialIndicators/queries.ts': [],
      'useAccounting/queries.ts': ['accountingAccounts'],
      'useSupplierPayments/index.ts': [],
      'useSupplierInvoices/queries.ts': ['supplierInvoiceTaxPreview'],
      'useGoodsReceipts/queries.ts': [],
      'usePurchases/queries.ts': ['supplierProductCandidates', 'supplierProducts']
    }
    for (const [file, excluded] of Object.entries(covered)) {
      const missing = operationsIn(file).filter(name => !excluded.includes(name) && !FINANCIAL_QUERY_NAMES.includes(name as never))
      expect({ file, missing }).toEqual({ file, missing: [] })
    }
  })

  it('every listed name is a real operation (pkg-hook, or the front for ProfitAndLoss)', () => {
    const known = allOperations()
    const unknown = FINANCIAL_QUERY_NAMES.filter(name => !known.has(name) && name !== 'ProfitAndLoss')
    expect(unknown).toEqual([])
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
    expect(client.refetchQueries).toHaveBeenCalledWith({ include: 'active', onQueryUpdated: expect.any(Function) })
    const { onQueryUpdated } = (client.refetchQueries.mock.calls[0] as unknown as [{ onQueryUpdated: (query: { queryName?: string }) => boolean }])[0]
    expect(onQueryUpdated({ queryName: 'GetDashboardSalesTrendMetrics' })).toBe(true)
    expect(onQueryUpdated({ queryName: 'GetModules' })).toBe(false)
    expect(FINANCIAL_QUERY_NAMES).toEqual(expect.arrayContaining(['getTodaySales', 'GetSalesIndicators', 'GetFinancialActivity', 'getOneSalesStore', 'getSalesStoreBoard']))

    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const failing = { refetchQueries: jest.fn(async () => { throw new Error('offline') }) }
    await expect(refreshFinancialViews(failing as never)).resolves.toBeUndefined()
    warn.mockRestore()
  })
})
