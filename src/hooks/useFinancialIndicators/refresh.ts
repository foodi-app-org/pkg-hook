import type { ApolloClient } from '@apollo/client'

/**
 * Active queries whose result depends on sales, refunds or cancellations.
 * Refreshed selectively after a confirmed financial change; inactive queries
 * are not refetched (they read fresh data when mounted again). Cache policies
 * are not touched globally.
 */
export const FINANCIAL_QUERY_NAMES = [
  'getTodaySales',
  'GetSalesAmountToday',
  'GetSalesIndicators',
  'GetFinancialActivity',
  'GetDashboardSummary',
  'GetDashboardSalesTrend',
  'getAllSalesStore',
  'getSalesStoreBoard',
  'getOneSalesStore'
] as const

/**
 * Never throws: a failed UI refresh must not look like a failed financial operation.
 * @param client
 */
export async function refreshFinancialViews (client: ApolloClient<object>): Promise<void> {
  try {
    await client.refetchQueries({ include: [...FINANCIAL_QUERY_NAMES] })
  } catch (error) {
    console.warn('[financial] refresh of financial views failed; data stays as last read', error)
  }
}

const FINANCIAL_TOPICS = new Set(['SALES', 'PAYMENTS'])

/**
 * Turns committed cash signals into refreshes: only CHANGE signals carrying a
 * financial topic count, and a burst within `debounceMs` yields one refresh.
 * @param refresh - Called once per burst.
 * @param debounceMs - Quiet time before refreshing.
 * @returns Signal handler.
 */
export function createFinancialSignalHandler (refresh: () => void, debounceMs = 300) {
  let timer: ReturnType<typeof setTimeout> | null = null

  return (event: { kind: string, topics: readonly string[] }): void => {
    if (event.kind !== 'CHANGE' || !event.topics.some(topic => FINANCIAL_TOPICS.has(topic))) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; refresh() }, debounceMs)
  }
}
