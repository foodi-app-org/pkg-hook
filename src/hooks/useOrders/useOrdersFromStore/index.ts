import { RefetchWritePolicy, useQuery, WatchQueryFetchPolicy } from '@apollo/client'
import groupBy from 'lodash/groupBy'
import { GET_ALL_ORDER_FROM_STORE } from '../queries'

type OrderDate = string | Date | null | undefined


type UseOrdersProps = {
  callback?: (data: unknown) => unknown
  refetchWritePolicy?: RefetchWritePolicy
  refetchReadPolicy?: RefetchWritePolicy
  refetch?: () => void
  statusOrder?: string
  fromDate?: string
  toDate?: string
  nextFetchPolicy?: WatchQueryFetchPolicy
  fetchPolicy?: WatchQueryFetchPolicy
  pollInterval?: number
  onError?: (error: any) => void,
    search?: string
  channel?: number
  /** Only sales registered on this table. */
  tableId?: string | null
}

const toApiDate = (date: OrderDate): string | undefined => {
  if (!date) return undefined
  if (date instanceof Date) return Number.isFinite(date.getTime()) ? date.toISOString() : undefined
  return date
}

export const useOrdersFromStore = ({
  callback, fromDate, toDate, search, channel, tableId
}: UseOrdersProps = {}) => {
  const { data, loading, refetch, error, called, networkStatus } = useQuery(GET_ALL_ORDER_FROM_STORE, {
    notifyOnNetworkStatusChange: true,
    fetchPolicy: 'network-only',
    variables: {
      fromDate: toApiDate(fromDate),
      toDate: toApiDate(toDate),
      search: search || undefined,
      channel,
      tableId: tableId || undefined
    },
    onCompleted: (response: unknown) => callback?.(response)
  })

  const list = data?.getAllSalesStore ?? []
  const grouped = groupBy(list, 'status')
  // `orders` (flat list) and `networkStatus` are what the admin orders board
  // consumes; the grouped first element is kept for existing callers.
  return [grouped, { orders: list, networkStatus, refetch, loading: called ? loading : true, error }] as const
}
