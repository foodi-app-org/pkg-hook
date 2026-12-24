import { gql, useQuery } from '@apollo/client'
import { useMemo } from 'react'

import type { DashboardMetricDefinition } from '../useSalesTrend/types'

const GET_DASHBOARD_METRIC_CATALOG = gql`
  query GetDashboardMetricCatalog {
    getDashboardMetricCatalog {
      id
      group
      unit
      label
      description
      additive
      chart
      negativeIsBad
    }
  }
`

const EMPTY_CATALOG: DashboardMetricDefinition[] = []

/**
 * Server catalog of dashboard metrics: the single source of labels, units,
 * chart kind and sign. It rarely changes, so it is read from cache once and
 * kept. Groups the user may not see (permissions) simply do not come back; a
 * failed request yields an empty catalog and the caller falls back to its
 * previous view.
 *
 * @param options - `skip` to avoid the request.
 * @param options.skip Omite la consulta.
 * @returns A tuple `[catalog, { loading, error, refetch }]`.
 */
export const useDashboardMetricCatalog = (options: { skip?: boolean } = {}) => {
  const { skip = false } = options
  const { data, loading, error, refetch } = useQuery(GET_DASHBOARD_METRIC_CATALOG, {
    skip,
    fetchPolicy: 'cache-first',
    nextFetchPolicy: 'cache-first'
  })

  const catalog = useMemo(
    (): DashboardMetricDefinition[] => {
      const items: DashboardMetricDefinition[] | undefined = data?.getDashboardMetricCatalog
      return Array.isArray(items) ? items : EMPTY_CATALOG
    },
    [data]
  )

  return [catalog, { loading, error, refetch }] as const
}
