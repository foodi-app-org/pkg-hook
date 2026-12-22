import { gql, useQuery } from '@apollo/client'
import { useMemo } from 'react'

import type { ProfitVerdict } from '../useSalesTrend/types'

export const GET_PRODUCT_PROFITABILITY_TREND = gql`
  query GetProductProfitabilityTrend($productId: ID!, $months: Int) {
    getProductProfitabilityTrend(productId: $productId, months: $months) {
      month
      startAt
      endAt
      units
      revenueExTax
      cost
      profit
      marginPct
      verdict
      taxedPeriod
    }
  }
`

/** One civil month (store time zone) of a product's profitability; `null` = the engine could not compute it. */
export interface ProductProfitabilityTrendPoint {
  /** YYYY-MM in the store time zone; the last one is the current (partial) month. */
  month: string
  startAt: string
  endAt: string
  units: number
  revenueExTax: number | null
  cost: number | null
  profit: number | null
  marginPct: number | null
  verdict: ProfitVerdict
  /** The month had taxed sales: the per-product revenue without taxes cannot be separated (stays `null`). */
  taxedPeriod: boolean
}

export interface UseProductProfitabilityTrendOptions {
  /** Months to read (server default 6, max 12). */
  months?: number
  skip?: boolean
}

/**
 * Monthly profitability of one product from the server's single engine (same numbers as the
 * diagnosis and the dashboard table). Unknown months come back as `null`, never zero.
 *
 * @param productId - Product id; the query is skipped without it.
 * @param options - Months and skip.
 * @returns A tuple `[points, { loading, error, refetch }]`.
 */
export const useProductProfitabilityTrend = (
  productId: string | null | undefined,
  options: UseProductProfitabilityTrendOptions = {}
) => {
  const { months = 6, skip = false } = options
  const variables = useMemo(() => ({ productId: productId ?? '', months }), [productId, months])

  const { data, loading, error, refetch } = useQuery(GET_PRODUCT_PROFITABILITY_TREND, {
    variables,
    skip: skip || !productId,
    fetchPolicy: 'cache-and-network'
  })

  const points: ProductProfitabilityTrendPoint[] = data?.getProductProfitabilityTrend ?? []

  return [points, { loading, error, refetch }] as const
}
