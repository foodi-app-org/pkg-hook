import { gql, useQuery } from '@apollo/client'

import { DashboardFilterInput } from '../useDashboardSummary'

export const GET_RECENT_ORDERS = gql`
  query GetDashboardRecentOrders($filter: DashboardFilterInput) {
    getDashboardRecentOrders(filter: $filter) {
      total
      page
      pageSize
      hasMore
      nextCursor
      rows {
        orderId
        code
        productSummary
        extraItems
        createdAt
        statusState
        total
        discountType
        discountAmount
        netTotal
      }
    }
  }
`

/** One recent order as the dashboard widget shows it (amounts come computed from the backend). */
export interface RecentOrderRow {
  orderId: string
  code: string
  productSummary: string
  extraItems: number
  createdAt: string
  /** Persisted `order_status_types.state` (0–5). */
  statusState: number
  /** Gross sale value before the order discount. */
  total: number
  discountType?: string | null
  discountAmount?: number | null
  netTotal?: number | null
}

export interface RecentOrdersPage {
  rows: RecentOrderRow[]
  /** Null with a free-text search (the backend does not count the whole period). */
  total: number | null
  page: number
  pageSize: number
  hasMore: boolean
  nextCursor: string | null
}

/** Recent-orders filter: period + status states + keyset cursor + code search. */
export interface RecentOrdersFilter extends DashboardFilterInput {
  statusStates?: number[]
  after?: string
}

/**
 * Recent orders of the period, paged by cursor (`after` = `nextCursor` of the previous page).
 *
 * Cache: each (period, statuses, search, cursor) combination is its own Apollo entry. The mount
 * reads the network once; a combination already seen (filter or page revisited) is served from the
 * cache (`nextFetchPolicy: 'cache-first'`) until `refetch`. `previousData` keeps the last rows on
 * screen while another combination loads; Apollo only exposes the result of the current variables,
 * so a late answer for an older search never replaces the newer one.
 *
 * @param filter - Period plus statusStates/search/after/pageSize.
 * @param options.skip - Hold the request, e.g. while the store's status types load.
 * @param root0 Opciones de la consulta.
 * @param root0.skip Omite la consulta.
 * @returns `[page, { loading, refreshing, stale, error, refetch }]`.
 */
export const useRecentOrders = (filter: RecentOrdersFilter = {}, { skip = false }: { skip?: boolean } = {}) => {
  const { data, previousData, loading, error, refetch } = useQuery(GET_RECENT_ORDERS, {
    variables: { filter },
    skip,
    fetchPolicy: 'cache-and-network',
    nextFetchPolicy: 'cache-first',
    notifyOnNetworkStatusChange: true
  })
  const current: RecentOrdersPage | undefined = data?.getDashboardRecentOrders
  const page: RecentOrdersPage | undefined = current ?? previousData?.getDashboardRecentOrders

  return [page, {
    loading,
    /** Rows are on screen and a newer result is loading (filter/page change or refetch). */
    refreshing: loading && page !== undefined,
    /** `page` belongs to the previous variables (shown while the current ones load). */
    stale: current === undefined && page !== undefined,
    error,
    refetch
  }] as const
}
