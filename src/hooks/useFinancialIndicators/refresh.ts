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
