'use client'

import { useApolloClient, useQuery } from '@apollo/client'
import { useCallback, useRef } from 'react'

import { useCashRealtime } from '../useCashManagement/useCashRealtime'

import { GET_FINANCIAL_ACTIVITY, GET_SALES_INDICATORS } from './queries'
import { refreshFinancialViews } from './refresh'

import type { FinancialActivityItem, SalesIndicators } from './types'
import type { CashSignal } from '../useCashManagement/subscriptions'
import type { DashboardFilterInput } from '../useDashboardSummary'

export * from './queries'
export * from './refresh'
export * from './types'

/**
 * Sales KPIs from the single backend engine (period flows + cohort at the cut-off).
 * @param filter
 * @param asOf
 * @param enabled
 */
export function useSalesIndicators (filter: DashboardFilterInput = { preset: 'day' }, asOf: 'NOW' | 'PERIOD_CLOSE' = 'NOW', enabled = true) {
  const { data, loading, error, refetch } = useQuery<{ getSalesIndicators: SalesIndicators }>(GET_SALES_INDICATORS, {
    variables: { filter, asOf }, skip: !enabled, fetchPolicy: 'cache-and-network', nextFetchPolicy: 'cache-first'
  })

  return [data?.getSalesIndicators ?? null, { loading, error, refetch }] as const
}

/**
 * Refunds and cancellations of the store, newest first.
 * @param limit
 * @param enabled
 */
export function useFinancialActivity (limit = 20, enabled = true) {
  const { data, loading, error, refetch } = useQuery<{ getFinancialActivity: FinancialActivityItem[] }>(GET_FINANCIAL_ACTIVITY, {
    variables: { limit }, skip: !enabled, fetchPolicy: 'cache-and-network', nextFetchPolicy: 'cache-first'
  })

  return [data?.getFinancialActivity ?? [], { loading, error, refetch }] as const
}

const FINANCIAL_TOPICS = new Set(['SALES', 'PAYMENTS'])
const REFRESH_DEBOUNCE_MS = 300

/**
 * Keeps every open financial view current for all authorized sessions of the
 * store, reusing the committed cash signal (`cashManagementChanged`). Several
 * signals within the debounce window cause one refresh.
 * @param storeId
 * @param enabled
 */
export function useFinancialRealtime (storeId: string, enabled: boolean) {
  const client = useApolloClient()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onSignal = useCallback((event: CashSignal) => {
    if (event.kind !== 'CHANGE' || !event.topics.some(topic => FINANCIAL_TOPICS.has(topic))) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { timer.current = null; void refreshFinancialViews(client) }, REFRESH_DEBOUNCE_MS)
  }, [client])
  useCashRealtime(storeId, enabled && Boolean(storeId), onSignal, () => undefined)
}
