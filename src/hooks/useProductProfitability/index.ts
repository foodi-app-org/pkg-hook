import { gql, useQuery } from '@apollo/client'
import { useMemo } from 'react'

import type { DashboardFilterInput } from '../useDashboardSummary'
import type { ProfitVerdict } from '../useSalesTrend/types'

export const GET_PRODUCT_PROFITABILITY = gql`
  query GetProductProfitability($productId: ID!, $filter: DashboardFilterInput) {
    getProductProfitability(productId: $productId, filter: $filter) {
      productId
      productName
      verdict
      alert
      targetMarginPct
      taxLabel
      priceIncludesTax
      supplierName
      period { startAt endAt }
      unit { price base tax cost costSource profit marginPct markupPct verdict }
      history { units revenueExTax cost profit marginPct markupPct verdict }
      replacement { cost profit marginPct verdict }
      reasons { code severity amount percent units }
      recommendations { code price cost }
    }
  }
`

export type ProductCostSource = 'AVERAGE' | 'SALES_HISTORY' | 'SUPPLIER_LAST' | 'NONE'
export type ProductProfitSeverity = 'CRITICAL' | 'WARNING' | 'INFO'

export type ProductProfitReasonCode =
  | 'SELLING_BELOW_COST' | 'ZERO_MARGIN' | 'MARGIN_BELOW_TARGET' | 'HISTORY_LOSS' | 'HISTORY_BELOW_TARGET' | 'HISTORY_ZERO_MARGIN'
  | 'REALIZED_MARGIN_LOWER' | 'SUPPLIER_COST_UP' | 'COST_PROVISIONAL' | 'COST_UNKNOWN' | 'PRICE_MISSING'
  | 'TAX_UNDETERMINED' | 'HISTORY_TAXED_UNAVAILABLE' | 'HISTORY_COST_INCOMPLETE' | 'NO_SALES_IN_PERIOD'
  | 'EXTRAS_COST_UNATTRIBUTED' | 'COST_ESTIMATED' | 'STOCK_NOT_TRACKED'

export type ProductProfitRecommendationCode =
  | 'RAISE_PRICE' | 'NEGOTIATE_COST' | 'REVIEW_DISCOUNTS' | 'REVIEW_SUPPLIER' | 'REGISTER_COST'
  | 'INVOICE_RECEIPT' | 'SET_PRICE' | 'REVIEW_TAX' | 'SET_TARGET_MARGIN'

export interface ProductProfitability {
  productId: string
  productName: string | null
  verdict: ProfitVerdict
  /** The product is not profitable (loss, break-even or below the target) or the supplier's last cost makes it so. */
  alert: boolean
  targetMarginPct: number | null
  taxLabel: string | null
  priceIncludesTax: boolean | null
  supplierName: string | null
  period: { startAt: string, endAt: string }
  unit: {
    price: number | null
    base: number | null
    tax: number | null
    cost: number | null
    costSource: ProductCostSource
    profit: number | null
    marginPct: number | null
    markupPct: number | null
    verdict: ProfitVerdict
  }
  history: { units: number, revenueExTax: number | null, cost: number | null, profit: number | null, marginPct: number | null, markupPct: number | null, verdict: ProfitVerdict } | null
  replacement: { cost: number, profit: number | null, marginPct: number | null, verdict: ProfitVerdict } | null
  reasons: Array<{ code: ProductProfitReasonCode, severity: ProductProfitSeverity, amount: number | null, percent: number | null, units: number | null }>
  recommendations: Array<{ code: ProductProfitRecommendationCode, price: number | null, cost: number | null }>
}

export interface UseProductProfitabilityOptions {
  /** Period of the realized result; the server defaults to the last 90 days. */
  filter?: DashboardFilterInput | null
  skip?: boolean
}

/**
 * Profitability diagnosis of one product from the server's single engine (the same one behind the
 * dashboard profitability table): unit economics with the checkout tax engine, realized result of
 * the period, supplier replacement cost, reasons and recommendations. Unknown data comes back as
 * `null`, never zero.
 *
 * @param productId - Product id; the query is skipped without it.
 * @param options - Optional period filter and skip.
 * @returns A tuple `[profitability, { loading, error, refetch }]`.
 */
export const useProductProfitability = (
  productId: string | null | undefined,
  options: UseProductProfitabilityOptions = {}
) => {
  const { filter = null, skip = false } = options
  const variables = useMemo(() => ({ productId: productId ?? '', filter }), [productId, filter])

  const { data, loading, error, refetch } = useQuery(GET_PRODUCT_PROFITABILITY, {
    variables,
    skip: skip || !productId,
    fetchPolicy: 'cache-and-network'
  })

  const profitability: ProductProfitability | null = data?.getProductProfitability ?? null

  return [profitability, { loading, error, refetch }] as const
}
