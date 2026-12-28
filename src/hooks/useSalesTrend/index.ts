import { gql, useQuery } from '@apollo/client'
import { useMemo } from 'react'

import { DashboardFilterInput } from '../useDashboardSummary'

import type { SalesTrend, SalesTrendGranularity } from './types'

export * from './financialMetrics'
export * from './metrics'
export * from './periods'
export * from './types'

/**
 * Same trend plus the catalog metrics asked for. Kept as a separate document so
 * a request without `metrics` is byte-for-byte the previous query.
 */
const GET_SALES_TREND_METRICS = gql`
  fragment SalesTrendMetricPointFields on DashboardTrendPoint {
    bucket
    revenue
    orders
    grossRevenue
    refunds
    refundCount
    discounts
    taxes
    tips
    delivery
    unitsSold
    averageTicket
    status
    metrics { id value }
  }

  query GetDashboardSalesTrendMetrics($filter: DashboardFilterInput, $metrics: [String!]) {
    getDashboardSalesTrend(filter: $filter, metrics: $metrics) {
      granularity
      isPartial
      asOf
      range { startAt endAt timezone }
      previousRange { startAt endAt timezone }
      totalRevenue
      totalGrossRevenue
      totalRefunds
      totalOrders
      totalGrossOrders
      averageTicket
      currentNetAverageTicket
      totalDiscounts
      totalTaxes
      totalTips
      totalDelivery
      totalUnitsSold
      totalRefundCount
      totalCorrectedSales
      totalCorrections
      pendingRefunds
      cancelledOrders
      partiallyRefundedOrders
      fullyRefundedOrders
      metrics { id value previous changeAbs changePct }
      coverage { unitsPct amountPct soldUnits unknownCostUnits }
      notes
      points { ...SalesTrendMetricPointFields }
      previousPoints { ...SalesTrendMetricPointFields }
    }
  }
`

const GET_SALES_TREND = gql`
  fragment SalesTrendPointFields on DashboardTrendPoint {
    bucket
    revenue
    orders
    grossRevenue
    refunds
    refundCount
    discounts
    taxes
    tips
    delivery
    unitsSold
    averageTicket
    status
  }

  query GetDashboardSalesTrend($filter: DashboardFilterInput) {
    getDashboardSalesTrend(filter: $filter) {
      granularity
      isPartial
      asOf
      range { startAt endAt timezone }
      previousRange { startAt endAt timezone }
      totalRevenue
      totalGrossRevenue
      totalRefunds
      totalOrders
      totalGrossOrders
      averageTicket
      currentNetAverageTicket
      totalDiscounts
      totalTaxes
      totalTips
      totalDelivery
      totalUnitsSold
      totalRefundCount
      totalCorrectedSales
      totalCorrections
      pendingRefunds
      cancelledOrders
      partiallyRefundedOrders
      fullyRefundedOrders
      points { ...SalesTrendPointFields }
      previousPoints { ...SalesTrendPointFields }
    }
  }
`

export interface UseSalesTrendOptions {
  /** Explicit granularity; `auto`/absent lets the server choose from the range. */
  granularity?: SalesTrendGranularity | 'auto'
  /** Skips the query (e.g. an incomplete custom range). */
  skip?: boolean
  /**
   * Catalog metric ids to return per interval and as totals, in the order
   * requested. Absent or empty: the query is the previous one, unchanged.
   */
  metrics?: readonly string[]
}

/**
 * Fetches the sales trend time-series for the given period: every indicator
 * per interval, the previous period aligned by index and the period totals.
 * Granularity is resolved by the backend from the range length unless one is
 * requested. Toggling series or switching interval/accumulated never refetches:
 * one payload carries every indicator.
 *
 * While a new period loads, the previous payload stays available (flagged as
 * `refreshing`) so the chart does not blink; it is replaced as soon as the
 * new one arrives.
 *
 * @param filter - Dashboard period/filters.
 * @param options - Granularity, skip and optional catalog `metrics`.
 * @returns A tuple `[salesTrend, { loading, error, refetch, refreshing, isStale, isOffline }]`.
 */
export const useSalesTrend = (filter: DashboardFilterInput = {}, options: UseSalesTrendOptions = {}) => {
  const { granularity, skip = false, metrics } = options
  const metricsKey = metrics && metrics.length > 0 ? metrics.join(',') : ''

  const variables = useMemo(
    () => ({
      filter: granularity && granularity !== 'auto' ? { ...filter, granularity } : filter,
      ...(metricsKey ? { metrics: metricsKey.split(',') } : {})
    }),
    [filter, granularity, metricsKey]
  )

  const { data, previousData, loading, error, refetch } = useQuery(metricsKey ? GET_SALES_TREND_METRICS : GET_SALES_TREND, {
    variables,
    skip,
    fetchPolicy: 'cache-and-network',
    notifyOnNetworkStatusChange: true
  })

  const current: SalesTrend | undefined = data?.getDashboardSalesTrend
  // Keep the last payload on screen while the next one loads.
  const stale: SalesTrend | undefined = loading ? previousData?.getDashboardSalesTrend : undefined
  const trend = current ?? stale

  return [
    trend,
    {
      loading,
      error,
      refetch,
      /** A payload is on screen while another request is in flight. */
      refreshing: loading && Boolean(trend),
      /** The payload on screen belongs to the previous variables. */
      isStale: !current && Boolean(stale),
      /** The request failed at the network level (no server answer). */
      isOffline: Boolean(error?.networkError)
    }
  ] as const
}
