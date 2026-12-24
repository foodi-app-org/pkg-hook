import { useQuery } from '@apollo/client'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { groupBy } from '../../../utils/groupBy'
import { GET_SALES_STORE_BOARD } from '../queries'

type OrderDate = string | Date | null | undefined

/** Server order of the board (getSalesStoreBoard). */
/** MANUAL: the position people gave each card on the board (unplaced cards by date). */
export type SalesBoardSort = 'MANUAL' | 'NEWEST' | 'OLDEST' | 'AMOUNT_DESC' | 'AMOUNT_ASC'

/** Board column id of the orders whose status is no longer a column (server constant). */
export const UNCLASSIFIED_SALES_COLUMN = '__unclassified__'

/** Page key of the list layout (one page over every listed column). */
export const SALES_LIST_PAGE = '__list__'

export const SALES_BOARD_PAGE_SIZE = 20

export type SalesBoardCount = { columnId: string; count: number; refundPending: number }

export type SalesBoardPageInfo = { page: number; totalPages: number; totalRecords: number }

export type BoardPage = {
  columnIds: string[]
  pagination: { totalRecords: number; totalPages: number; currentPage: number }
  data: Array<Record<string, unknown> & { pCodeRef: string }>
}

type BoardResponse = {
  getSalesStoreBoard?: {
    counts: SalesBoardCount[]
    unclassified: SalesBoardCount
    pages: BoardPage[]
  } | null
}

type UseOrdersProps = {
  callback?: (data: unknown) => unknown
  fromDate?: string
  toDate?: string
  onError?: (error: any) => void
  search?: string
  channel?: number
  /** Only sales registered on this table. */
  tableId?: string | null
  sort?: SalesBoardSort
  /**
   * 'columns': one page per entry of `columnIds` (each column pages on its own);
   * 'list': one page over `columnIds` in board order (empty = every column).
   */
  layout?: 'columns' | 'list'
  /** Board column ids to page (board: visible columns, unclassified included when wanted). */
  columnIds?: readonly string[]
  pageSize?: number
}

const toApiDate = (date: OrderDate): string | undefined => {
  if (!date) return undefined
  if (date instanceof Date) return Number.isFinite(date.getTime()) ? date.toISOString() : undefined
  return date
}

const NO_COLUMNS: readonly string[] = []

export type BoardPageRequest = { key: string; columnIds: string[]; page: number }

/**
 * Pages to ask for: one per board column, or one global page for the list.
 * @param layout
 * @param columnIds
 * @param pages
 * @returns Page requests in request order.
 */
export function boardPageRequests (layout: 'columns' | 'list', columnIds: readonly string[], pages: Readonly<Record<string, number>>): BoardPageRequest[] {
  return layout === 'list'
    ? [{ key: SALES_LIST_PAGE, columnIds: [...columnIds], page: pages[SALES_LIST_PAGE] ?? 1 }]
    : columnIds.map(id => ({ key: id, columnIds: [id], page: pages[id] ?? 1 }))
}

/**
 * Page state of each requested key, from the response (same order as the request).
 * @param pages
 * @param requested
 * @returns Page state by key.
 */
export function boardPageInfo (pages: readonly BoardPage[], requested: readonly BoardPageRequest[]): Record<string, SalesBoardPageInfo> {
  const info: Record<string, SalesBoardPageInfo> = {}
  pages.forEach((page, index) => {
    const key = requested[index]?.key
    if (key) info[key] = { page: page.pagination.currentPage, totalPages: page.pagination.totalPages, totalRecords: page.pagination.totalRecords }
  })
  return info
}

/**
 * Orders of every page, once each (a sale belongs to one column).
 * @param pages
 * @returns Orders without repeats, in page order.
 */
export function boardOrders (pages: readonly BoardPage[]): Array<Record<string, unknown> & { pCodeRef: string }> {
  const seen = new Set<string>()
  const out: Array<Record<string, unknown> & { pCodeRef: string }> = []
  for (const page of pages) {
    for (const order of page.data) {
      if (!seen.has(order.pCodeRef)) { seen.add(order.pCodeRef); out.push(order) }
    }
  }
  return out
}

/**
 * Keys whose current page is past the last one (the column shrank): page to move them to.
 * @param pages
 * @param info
 * @returns Last valid page by key, only for keys out of range.
 */
export function pagesOutOfRange (pages: Readonly<Record<string, number>>, info: Readonly<Record<string, SalesBoardPageInfo>>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [key, state] of Object.entries(info)) {
    const last = Math.max(1, state.totalPages)
    if ((pages[key] ?? 1) > last) out[key] = last
  }
  return out
}

/**
 * Filter identity: any change restarts every column at page 1.
 * @param input
 * @param input.from
 * @param input.to
 * @param input.search
 * @param input.channel
 * @param input.tableId
 * @param input.sort
 * @param input.layout
 * @param input.columnIds
 * @param input.pageSize
 * @returns Stable key of the filters.
 */
export const boardFilterKey = (input: { from?: string; to?: string; search?: string; channel?: number; tableId?: string | null; sort: SalesBoardSort; layout: 'columns' | 'list'; columnIds: readonly string[]; pageSize: number }): string =>
  JSON.stringify([input.from, input.to, input.search || '', input.channel ?? null, input.tableId || null, input.sort, input.layout,
    input.layout === 'list' ? input.columnIds.join('|') : '', input.pageSize])

/**
 * Orders of the store for the board and the list, paged on the server (getSalesStoreBoard).
 *
 * Every filter (range, search, channel, table, sort, layout, listed columns) resets the pages; each
 * board column keeps its own page. Counts are the exact totals of the filters for every column, not
 * the rows of the current pages. Apollo only renders the response of the current variables, so a
 * late response of an older page or filter never replaces a newer one, and identical in-flight
 * requests are deduplicated.
 * @param root0
 * @param root0.callback
 * @param root0.onError
 * @param root0.fromDate
 * @param root0.toDate
 * @param root0.search
 * @param root0.channel
 * @param root0.tableId
 * @param root0.sort
 * @param root0.layout
 * @param root0.columnIds
 * @param root0.pageSize
 * @returns Grouped orders (legacy) and the paged board state.
 */
export const useOrdersFromStore = ({
  callback, onError, fromDate, toDate, search, channel, tableId,
  sort = 'NEWEST', layout = 'columns', columnIds = NO_COLUMNS, pageSize = SALES_BOARD_PAGE_SIZE
}: UseOrdersProps = {}) => {
  const from = toApiDate(fromDate)
  const to = toApiDate(toDate)
  const columnsKey = columnIds.join('|')
  const filterKey = boardFilterKey({ from, to, search, channel, tableId, sort, layout, columnIds, pageSize })
  const [paging, setPaging] = useState<{ key: string; pages: Record<string, number> }>({ key: filterKey, pages: {} })
  const pages = useMemo(() => paging.key === filterKey ? paging.pages : {}, [paging, filterKey])

  const requested = useMemo(() => boardPageRequests(layout, columnsKey ? columnsKey.split('|') : [], pages), [layout, columnsKey, pages])

  const { data, previousData, loading, refetch, error, called, networkStatus } = useQuery<BoardResponse>(GET_SALES_STORE_BOARD, {
    notifyOnNetworkStatusChange: true,
    fetchPolicy: 'network-only',
    nextFetchPolicy: 'cache-first',
    // The board needs its columns before asking for their pages; the range is mandatory.
    skip: !from || !to || (layout === 'columns' && requested.length === 0),
    variables: {
      fromDate: from,
      toDate: to,
      search: search || undefined,
      channel,
      tableId: tableId || undefined,
      sort,
      pageSize,
      pages: requested.map(({ columnIds: ids, page }) => ({ columnIds: ids, page }))
    },
    onCompleted: (response: unknown) => callback?.(response),
    onError
  })

  // While a new page or filter loads, the previous result stays on screen.
  const board = (data ?? previousData)?.getSalesStoreBoard ?? null

  const pageInfo = useMemo(() => boardPageInfo(board?.pages ?? [], requested), [board, requested])

  const setPage = useCallback((key: string, page: number) => {
    setPaging(current => {
      const base = current.key === filterKey ? current.pages : {}
      return { key: filterKey, pages: { ...base, [key]: Math.max(1, Math.trunc(page)) } }
    })
  }, [filterKey])

  // A move or a refund can shrink a column: keep each page inside its range.
  useEffect(() => {
    if (!data?.getSalesStoreBoard) return
    for (const [key, page] of Object.entries(pagesOutOfRange(pages, pageInfo))) setPage(key, page)
  }, [data, pageInfo, pages, setPage])

  const list = useMemo(() => boardOrders(board?.pages ?? []), [board])

  const counts = useMemo(() => Object.fromEntries((board?.counts ?? []).map(c => [c.columnId, c])) as Record<string, SalesBoardCount>, [board])
  const grouped = useMemo(() => groupBy(list, 'status'), [list])

  return [grouped, {
    orders: list,
    counts,
    unclassified: board?.unclassified ?? { columnId: UNCLASSIFIED_SALES_COLUMN, count: 0, refundPending: 0 },
    pageInfo,
    setPage,
    networkStatus,
    refetch,
    loading: called ? loading : true,
    error
  }] as const
}
