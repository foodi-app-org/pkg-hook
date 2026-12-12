'use client'
import { useEffect, useMemo } from 'react'

import { useSaleRefunds } from '../useSaleRefunds'
import { useGetSale } from '../useSales/useGetSale'

import { buildSaleRefundLines } from './lines'

import type { RefundableSaleSnapshot } from './lines'
import type { ApolloError } from '@apollo/client'

export * from './lines'

/**
 * Sold lines of a sale with their refund state: the sale (carts + financials) crossed with
 * the refund preview. Lines carry a verified breakdown only when the sale's financials are
 * verified; a sale or preview from another reference is discarded.
 * @param saleReference - Sale reference (pCodeRef).
 * @returns Presentation lines, refund state per shoppingCartId, sale-level summary, loading and error.
 */
export function useSaleRefundLines (saleReference: string) {
  const reference = saleReference.trim()
  const { handleGetSale, sale, loading: saleLoading, error: saleError } = useGetSale()
  const refunds = useSaleRefunds(reference)

  useEffect(() => {
    if (reference === '') return
    handleGetSale(reference).catch((error: unknown) => console.warn('[refunds] sale load failed', error))
  }, [reference, handleGetSale])

  const snapshot = sale as RefundableSaleSnapshot | null
  const result = useMemo(
    () => buildSaleRefundLines(reference, snapshot, refunds.preview),
    [reference, snapshot, refunds.preview]
  )
  const error: ApolloError | undefined = saleError ?? refunds.error

  return {
    products: result.products,
    lines: result.lines,
    summary: result.summary,
    loading: saleLoading || refunds.loading,
    error
  }
}
