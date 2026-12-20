import { gql, useMutation, useQuery } from '@apollo/client'

const MOVE_ORDER_BOARD_STATUS = gql`
  mutation MoveOrderBoardStatus($input: MoveOrderBoardInput!) {
    moveOrderBoardStatus(input: $input) {
      success
      message
      code
      data {
        pCodeRef
        fromStatusId
        toStatusId
        toStatusName
        changed
        changedAt
      }
    }
  }
`

export interface MoveOrderBoardInput {
  pCodeRef: string
  expectedStatusId: string
  toStatusId: string
  /** Manual order: card right above the dropped one in the target column (null: first). */
  abovePCodeRef?: string | null
  /** Manual order: card right below (null: last). Both absent: by date. */
  belowPCodeRef?: string | null
}

export interface MoveOrderBoardResponse {
  success: boolean
  message: string
  code?: string | null
  data?: {
    pCodeRef: string
    fromStatusId: string
    toStatusId: string
    toStatusName: string
    changed: boolean
    changedAt: string
  } | null
}

/** Codes that ask the client to run an authorized flow instead of a plain move. */
export type OrderBoardFlowCode = 'REQUIRES_PAID_CANCELLATION' | 'REQUIRES_UNPAID_CANCELLATION' | 'SALE_REFUNDED'

/** Codes raised by the store's internal workflow. */
export type OrderWorkflowMoveCode = 'WORKFLOW_STATUS_LOCKED' | 'WORKFLOW_TRANSITION_NOT_ALLOWED'

/** Rejected move. `code` tells the board which flow to open (see OrderBoardFlowCode). */
export class OrderBoardMoveError extends Error {
  /**
   *
   * @param message
   * @param code
   */
  constructor (message: string, readonly code: string | null) {
    super(message)
    this.name = 'OrderBoardMoveError'
  }
}

export const GET_ORDER_BOARD_COLUMNS = gql`
  query GetOrderBoardColumns {
    getOrderBoardColumns {
      id kind title description color backgroundColor tone state acceptsDrop itemsDraggable category locked allowedTargets sortMode
    }
  }
`

export interface OrderBoardColumnRule {
  id: string
  kind: 'STATUS' | 'DERIVED'
  title: string
  description: string | null
  color: string | null
  backgroundColor: string | null
  tone: string | null
  state: number | null
  acceptsDrop: boolean
  itemsDraggable: boolean
  /** FINANCIAL moves money/accounting (CONCLUIDA, DEVUELTAS, RECHAZADA); INTERNAL is operational only. */
  category: 'FINANCIAL' | 'INTERNAL'
  /** Final status of the store workflow: its cards cannot leave by drag. */
  locked: boolean
  /** Internal columns reachable from this one; null means any (workflow off or financial column). */
  allowedTargets: string[] | null
  /** MANUAL: cards keep the position people give them (unplaced ones by date); DATE: newest first, no reordering. */
  sortMode: OrderBoardSortMode
}

export type OrderBoardSortMode = 'MANUAL' | 'DATE'

const SET_ORDER_BOARD_COLUMN_SORT = gql`
  mutation SetOrderBoardColumnSort($idStatus: ID!, $sortMode: OrderBoardSortMode!) {
    setOrderBoardColumnSort(idStatus: $idStatus, sortMode: $sortMode) { success message code }
  }
`

/**
 * Order of a stage's board column (store setting; needs settings/update).
 * @returns setColumnSort (throws OrderBoardMoveError with the server code) and mutation state.
 */
export function useSetOrderBoardColumnSort () {
  const [mutate, mutation] = useMutation<{
    setOrderBoardColumnSort: { success: boolean, message: string, code?: string | null }
  }, { idStatus: string, sortMode: OrderBoardSortMode }>(SET_ORDER_BOARD_COLUMN_SORT)

  const setColumnSort = async (idStatus: string, sortMode: OrderBoardSortMode): Promise<string> => {
    const response = await mutate({ variables: { idStatus, sortMode } })
    const result = response.data?.setOrderBoardColumnSort
    if (!result) throw new Error('No se recibió respuesta del servidor.')
    if (!result.success) throw new OrderBoardMoveError(result.message || 'No fue posible guardar el orden.', result.code ?? null)
    return result.message
  }

  return { setColumnSort, loading: mutation.loading }
}

/**
 * Board columns and their rules, decided by the backend (including derived
 * columns such as DEVUELTAS).
 * @returns Columns in display order and query state.
 */
export function useOrderBoardColumns () {
  const { data, loading, error, refetch } = useQuery<{ getOrderBoardColumns: OrderBoardColumnRule[] }>(GET_ORDER_BOARD_COLUMNS, {
    fetchPolicy: 'cache-and-network'
  })

  return { columns: data?.getOrderBoardColumns ?? [], loading, error, refetch }
}

/**
 * Moves a card to another operational column.
 * @returns moveOrder (throws OrderBoardMoveError with the server code) and mutation state.
 */
export function useMoveOrderOnBoard() {
  const [mutate, mutation] = useMutation<{
    moveOrderBoardStatus: MoveOrderBoardResponse
  }, { input: MoveOrderBoardInput }>(MOVE_ORDER_BOARD_STATUS)

  const moveOrder = async (input: MoveOrderBoardInput): Promise<MoveOrderBoardResponse> => {
    const response = await mutate({ variables: { input } })
    const result = response.data?.moveOrderBoardStatus
    if (!result) throw new Error('No se recibió respuesta del servidor.')
    if (!result.success) throw new OrderBoardMoveError(result.message || 'No fue posible mover la orden.', result.code ?? null)
    return result
  }

  return { moveOrder, loading: mutation.loading, error: mutation.error }
}
