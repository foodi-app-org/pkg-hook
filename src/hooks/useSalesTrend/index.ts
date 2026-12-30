import { ApolloError, gql, useQuery } from '@apollo/client'
import { useEffect, useMemo, useRef } from 'react'

import { DashboardFilterInput } from '../useDashboardSummary'

import { validSalesTrend } from './validation'

import type { SalesTrend, SalesTrendGranularity } from './types'

export * from './financialMetrics'
export * from './insights'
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
  /**
   * Keeps the last payload (flagged `isStale`) when the next request does not reach the server.
   * Never after an answer of the server: a lost permission or session must hide the figures.
   */
  keepOnConnectionError?: boolean
}

/**
 * The request never got an answer that decides anything (offline, timeout or a server failure).
 *
 * @param error - Query error.
 * @returns False for answers of the server such as 401 or 403.
 */
const isConnectionError = (error: ApolloError | undefined): boolean => {
  const networkError = error?.networkError
  if (!networkError) return false
  const status = 'statusCode' in networkError ? Number(networkError.statusCode) : 0
  return !(status >= 400 && status < 500)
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
 * @param options - Granularity, skip, optional catalog `metrics` and `keepOnConnectionError`.
 * @returns A tuple `[salesTrend, { loading, error, refetch, refreshing, isStale, isOffline }]`.
 */
export const useSalesTrend = (filter: DashboardFilterInput = {}, options: UseSalesTrendOptions = {}) => {
  const { granularity, skip = false, metrics, keepOnConnectionError = false } = options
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

  const refused = useRef(false)
  const received: SalesTrend | undefined = data?.getDashboardSalesTrend
  const invalid = Boolean(received) && !validSalesTrend(received)
  const payloadError = useMemo(() => invalid ? new ApolloError({ errorMessage: 'El servidor devolvió datos financieros inválidos. Intenta actualizar.' }) : undefined, [invalid])
  const failure = error ?? payloadError
  // A refusal on a refetch of the same variables can leave Apollo's old cache
  // in `data`. It must not remain visible (or reappear during a later retry).
  const freshResponse = !loading && !failure && Boolean(received)
  const blocked = invalid || Boolean(failure && !isConnectionError(failure)) || (refused.current && !freshResponse)
  const current = blocked ? undefined : received
  // After a refusal the earlier figures stay hidden until the server answers with data: neither a retry
  // nor a lost connection brings them back.
  useEffect(() => {
    if (loading) return
    if (failure && !isConnectionError(failure)) refused.current = true
    else if (!failure && current) refused.current = false
  }, [loading, failure, current])
  // Keep the last payload on screen while the next one loads.
  const keeps = !refused.current && !payloadError && (loading || (keepOnConnectionError && isConnectionError(error)))
  const previous: SalesTrend | undefined = previousData?.getDashboardSalesTrend
  const stale: SalesTrend | undefined = !skip && keeps && validSalesTrend(previous) ? previous : undefined
  const trend = skip ? undefined : current ?? stale

  return [
    trend,
    {
      loading,
      error: failure,
      refetch,
      /** A payload is on screen while another request is in flight. */
      refreshing: loading && Boolean(trend),
      /** The payload on screen belongs to the previous variables. */
      isStale: !current && Boolean(stale),
      /** The request got no answer at all (a 500 or a 401 is an answer: not a connection problem). */
      isOffline: Boolean(error?.networkError) && !('statusCode' in (error?.networkError ?? {}))
    }
  ] as const
}
