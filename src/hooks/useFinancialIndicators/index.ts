'use client'

import { useApolloClient, useQuery } from '@apollo/client'
import { useMemo } from 'react'

import { useCashRealtime } from '../useCashManagement/useCashRealtime'

import { GET_FINANCIAL_ACTIVITY, GET_SALES_INDICATORS } from './queries'
import { createFinancialSignalHandler, refreshFinancialViews } from './refresh'

import type { FinancialActivityItem, SalesIndicators } from './types'
import type { DashboardFilterInput } from '../useDashboardSummary'

export * from './queries'
export * from './refresh'
export * from './types'

/**
 * Sales KPIs from the single backend engine (period flows + cohort at the cut-off).
 * @param filter - Period and timezone.
 * @param asOf - NOW (current state) or PERIOD_CLOSE (state when the period ended).
 * @param enabled - Skip the query when false.
 * @returns Tuple of indicators and query state.
 */
export function useSalesIndicators (filter: DashboardFilterInput = { preset: 'day' }, asOf: 'NOW' | 'PERIOD_CLOSE' = 'NOW', enabled = true) {
  const { data, loading, error, refetch } = useQuery<{ getSalesIndicators: SalesIndicators }>(GET_SALES_INDICATORS, {
    variables: { filter, asOf }, skip: !enabled, fetchPolicy: 'cache-and-network', nextFetchPolicy: 'cache-first'
  })

  return [data?.getSalesIndicators ?? null, { loading, error, refetch }] as const
}

/**
 * Refunds and cancellations of the store, newest first.
 * @param limit - Maximum items (the server caps it at 50).
 * @param enabled - Skip the query when false.
 * @param saleReference - Restrict to one sale (its financial history).
 * @returns Tuple of activity items and query state.
 */
export function useFinancialActivity (limit = 20, enabled = true, saleReference?: string | null) {
  const { data, loading, error, refetch } = useQuery<{ getFinancialActivity: FinancialActivityItem[] }>(GET_FINANCIAL_ACTIVITY, {
    variables: { limit, saleReference: saleReference ?? null }, skip: !enabled, fetchPolicy: 'cache-and-network', nextFetchPolicy: 'cache-first'
  })

  return [data?.getFinancialActivity ?? [], { loading, error, refetch }] as const
}

/**
 * Keeps every open financial view current for all authorized sessions of the
 * store, reusing the committed cash signal (`cashManagementChanged`).
 * @param storeId - Store of the session.
 * @param enabled - Subscribe only when true.
 */
export function useFinancialRealtime (storeId: string, enabled: boolean) {
  const client = useApolloClient()
  const onSignal = useMemo(() => createFinancialSignalHandler(() => { void refreshFinancialViews(client) }), [client])
  useCashRealtime(storeId, enabled && Boolean(storeId), onSignal, () => undefined)
}
