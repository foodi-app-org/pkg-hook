import { gql, useQuery } from '@apollo/client'
import { useMemo } from 'react'

import type { DashboardFilterInput } from '../useDashboardSummary'
import type { ProfitVerdict } from '../useSalesTrend/types'

export const GET_UNPROFITABLE_PRODUCTS = gql`
  query GetUnprofitableProducts($filter: DashboardFilterInput, $limit: Int) {
    getUnprofitableProducts(filter: $filter, limit: $limit) {
      total
      unknown
      taxedPeriod
      items { id name verdict marginPct profit }
    }
  }
`

export interface UnprofitableProducts {
  total: number
  /** Products with sales whose verdict cannot be computed (taxed period without per-product base, or missing cost). */
  unknown: number
  /** The period had taxed sales: per-product revenue is unknown, so their verdict too. */
  taxedPeriod: boolean
  items: Array<{ id: string, name: string | null, verdict: ProfitVerdict, marginPct: number | null, profit: number | null }>
}

export interface UseUnprofitableProductsOptions {
  /** Period; the server defaults to the last 30 days in the store time zone. */
  filter?: DashboardFilterInput | null
  limit?: number
  skip?: boolean
}

/**
 * Products the server's single profitability engine flags as not profitable (loss, break-even or
 * below the target margin), largest loss first. Requires `finance.read`.
 *
 * @param options Filtro, límite y omisión de la consulta.
 * @returns A tuple `[result | null, { loading, error, refetch }]`.
 */
export const useUnprofitableProducts = (options: UseUnprofitableProductsOptions = {}) => {
  const { filter = null, limit = 10, skip = false } = options
  const variables = useMemo(() => ({ filter, limit }), [filter, limit])

  const { data, loading, error, refetch } = useQuery(GET_UNPROFITABLE_PRODUCTS, {
    variables,
    skip,
    fetchPolicy: 'cache-and-network'
  })

  const result: UnprofitableProducts | null = data?.getUnprofitableProducts ?? null

  return [result, { loading, error, refetch }] as const
}
