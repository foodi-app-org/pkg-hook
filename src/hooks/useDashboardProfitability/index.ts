import { gql, useQuery } from '@apollo/client'
import { useMemo } from 'react'

import { DashboardFilterInput } from '../useDashboardSummary'

import type {
  DashboardProfitability,
  DashboardProfitabilityDimension,
  DashboardProfitabilityOrder
} from '../useSalesTrend/types'

const GET_DASHBOARD_PROFITABILITY = gql`
  query GetDashboardProfitability(
    $filter: DashboardFilterInput
    $dimension: String!
    $order: String
    $limit: Int
    $offset: Int
  ) {
    getDashboardProfitability(filter: $filter, dimension: $dimension, order: $order, limit: $limit, offset: $offset) {
      total
      notes
      coverage { unitsPct amountPct soldUnits unknownCostUnits }
      rows {
        dimension
        id
        name
        units
        revenueExTax
        cost
        profit
        marginPct
        markupPct
        profitSharePct
        unknownCostUnits
        belowCost
        verdict
      }
    }
  }
`

export interface UseDashboardProfitabilityOptions {
  dimension: DashboardProfitabilityDimension
  order?: DashboardProfitabilityOrder
  limit?: number
  offset?: number
  skip?: boolean
}

/**
 * Profitability by product or category for the period: units, revenue without
 * tax, cost, gross profit, margin and markup. Costs the server does not know
 * come back as `null` (never zero) and are flagged per row.
 *
 * @param filter - Dashboard period/filters.
 * @param options - Dimension, order, page and skip.
 * @returns A tuple `[profitability, { loading, error, refetch, refreshing }]`.
 */
export const useDashboardProfitability = (
  filter: DashboardFilterInput = {},
  options: UseDashboardProfitabilityOptions
) => {
  const { dimension, order = 'PROFIT_DESC', limit = 20, offset = 0, skip = false } = options

  const variables = useMemo(
    () => ({ filter, dimension, order, limit, offset }),
    [filter, dimension, order, limit, offset]
  )

  const { data, previousData, loading, error, refetch } = useQuery(GET_DASHBOARD_PROFITABILITY, {
    variables,
    skip,
    fetchPolicy: 'cache-and-network',
    notifyOnNetworkStatusChange: true
  })

  const current: DashboardProfitability | undefined = data?.getDashboardProfitability
  // Keep the previous page on screen while the next one loads.
  const profitability = current ?? (loading ? previousData?.getDashboardProfitability as DashboardProfitability | undefined : undefined)

  return [
    profitability,
    { loading, error, refetch, refreshing: loading && Boolean(profitability) }
  ] as const
}
