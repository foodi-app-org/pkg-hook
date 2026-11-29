'use client'

import { gql, useMutation, useQuery } from '@apollo/client'
import { useCallback } from 'react'

/**
 * Store workflow for INTERNAL order statuses (Jira-style) and the store's own
 * statuses. FINANCIAL statuses (CONCLUIDA, RECHAZADA) are read-only here: they
 * move money and accounting and are governed by sales and cancellations.
 */

export type OrderStatusCategory = 'FINANCIAL' | 'INTERNAL'

export interface OrderWorkflowStatus {
  idStatus: string
  name: string
  description: string | null
  color: string | null
  backgroundColor: string | null
  state: number
  priority: number | null
  category: OrderStatusCategory
  /** Created by the store: can be renamed and removed. */
  custom: boolean
  /** Final status: an order cannot leave it by drag. */
  locked: boolean
}

export interface OrderWorkflowTransition { fromStatusId: string; toStatusId: string }

export interface OrderWorkflow {
  enabled: boolean
  version: number
  statuses: OrderWorkflowStatus[]
  transitions: OrderWorkflowTransition[]
}

export interface SaveOrderWorkflowInput {
  enabled: boolean
  transitions: OrderWorkflowTransition[]
  lockedStatusIds: string[]
  /** Version that was edited; a concurrent save fails with WORKFLOW_VERSION_CONFLICT. */
  expectedVersion: number
}

export interface OrderStatusDraft {
  name: string
  description?: string | null
  color?: string | null
  backgroundColor?: string | null
}

const WORKFLOW_FIELDS = gql`
  fragment OrderWorkflowFields on OrderWorkflow {
    enabled
    version
    statuses { idStatus name description color backgroundColor state priority category custom locked }
    transitions { fromStatusId toStatusId }
  }
`

export const GET_ORDER_WORKFLOW = gql`
  ${WORKFLOW_FIELDS}
  query GetOrderWorkflow { getOrderWorkflow { ...OrderWorkflowFields } }
`

const SAVE_ORDER_WORKFLOW = gql`
  ${WORKFLOW_FIELDS}
  mutation SaveOrderWorkflow($input: SaveOrderWorkflowInput!) {
    saveOrderWorkflow(input: $input) { success message code workflow { ...OrderWorkflowFields } }
  }
`

const CREATE_STATUS = gql`
  mutation CreateWorkflowStatus($data: OrderStatusTypeInput!) {
    createOrderStatusType(data: $data) { success message errors { message type } data { idStatus } }
  }
`
const UPDATE_STATUS = gql`
  mutation UpdateWorkflowStatus($data: UpdateOrderStatusTypeInput!) {
    updateOrderStatusType(data: $data) { idStatus name description color backgroundColor }
  }
`
const DELETE_STATUS = gql`
  mutation DeleteWorkflowStatus($idStatus: ID!) { deleteOrderStatusType(idStatus: $idStatus) }
`
const REORDER_STATUSES = gql`
  mutation ReorderWorkflowStatuses($data: [OrderStatusPriorityInput!]!) {
    updateOrderStatusPriorities(data: $data) { success message errors { message type } }
  }
`

/** Error with the server code (WORKFLOW_*) so the UI can react (e.g. reload on a version conflict). */
export class OrderWorkflowError extends Error {
  /**
   * @param message - Message from the server.
   * @param code - Server code, when known.
   */
  constructor (message: string, readonly code: string | null) {
    super(message)
    this.name = 'OrderWorkflowError'
  }
}

/** Every view that depends on statuses or the workflow. */
const REFETCH = ['GetOrderWorkflow', 'GetOrderBoardColumns', 'getAllOrderStatusTypes']

const graphQLCode = (error: unknown): string | null => {
  const first = (error as { graphQLErrors?: Array<{ extensions?: { code?: string } }> })?.graphQLErrors?.[0]
  return first?.extensions?.code ?? null
}
const graphQLMessage = (error: unknown, fallback: string): string => {
  const first = (error as { graphQLErrors?: Array<{ message?: string }> })?.graphQLErrors?.[0]
  return first?.message ?? (error instanceof Error ? error.message : fallback)
}

/**
 * Reads the store workflow and its statuses (internal first, then financial).
 * @param enabled - Skip the query when false.
 * @returns Workflow (null while loading) and query state.
 */
export function useOrderWorkflow (enabled = true) {
  const { data, loading, error, refetch } = useQuery<{ getOrderWorkflow: OrderWorkflow }>(GET_ORDER_WORKFLOW, {
    skip: !enabled, fetchPolicy: 'cache-and-network', nextFetchPolicy: 'cache-first'
  })

  return { workflow: data?.getOrderWorkflow ?? null, loading, error, refetch }
}

/**
 * Mutations of the workflow editor. Every call throws OrderWorkflowError on
 * failure and refreshes the board, the status list and the workflow on success.
 * @returns Actions and a combined loading flag.
 */
export function useOrderWorkflowActions () {
  const options = { refetchQueries: REFETCH, awaitRefetchQueries: true }
  const [saveMutation, save] = useMutation<{ saveOrderWorkflow: { success: boolean; message: string; code: string | null; workflow: OrderWorkflow | null } }>(SAVE_ORDER_WORKFLOW, options)
  const [createMutation, create] = useMutation<{ createOrderStatusType: { success: boolean; message: string; errors: Array<{ message: string; type: string | null }> | null; data: { idStatus: string } | null } }>(CREATE_STATUS, options)
  const [updateMutation, update] = useMutation(UPDATE_STATUS, options)
  const [deleteMutation, remove] = useMutation(DELETE_STATUS, options)
  const [reorderMutation, reorder] = useMutation<{ updateOrderStatusPriorities: { success: boolean; message: string; errors: Array<{ message: string; type: string | null }> | null } }>(REORDER_STATUSES, options)

  const guard = useCallback(async <T>(run: () => Promise<T>, fallback: string): Promise<T> => {
    try {
      return await run()
    } catch (error) {
      if (error instanceof OrderWorkflowError) throw error
      throw new OrderWorkflowError(graphQLMessage(error, fallback), graphQLCode(error))
    }
  }, [])

  const saveWorkflow = useCallback((input: SaveOrderWorkflowInput) => guard(async () => {
    const result = (await saveMutation({ variables: { input } })).data?.saveOrderWorkflow
    if (!result?.success || !result.workflow) throw new OrderWorkflowError(result?.message ?? 'No fue posible guardar el flujo.', result?.code ?? null)
    return result.workflow
  }, 'No fue posible guardar el flujo.'), [guard, saveMutation])

  const createStatus = useCallback((draft: OrderStatusDraft) => guard(async () => {
    const result = (await createMutation({ variables: { data: draft } })).data?.createOrderStatusType
    if (!result?.success || !result.data) throw new OrderWorkflowError(result?.message ?? 'No fue posible crear el estado.', result?.errors?.[0]?.type ?? null)
    return result.data.idStatus
  }, 'No fue posible crear el estado.'), [guard, createMutation])

  const updateStatus = useCallback((idStatus: string, draft: Partial<OrderStatusDraft>) => guard(async () => {
    await updateMutation({ variables: { data: { idStatus, ...draft } } })
  }, 'No fue posible actualizar el estado.'), [guard, updateMutation])

  const deleteStatus = useCallback((idStatus: string) => guard(async () => {
    await deleteMutation({ variables: { idStatus } })
  }, 'No fue posible eliminar el estado.'), [guard, deleteMutation])

  /** Only internal statuses are reordered; the server ignores financial ones. */
  const reorderStatuses = useCallback((orderedIds: string[]) => guard(async () => {
    const result = (await reorderMutation({ variables: { data: orderedIds.map((idStatus, priority) => ({ idStatus, priority })) } })).data?.updateOrderStatusPriorities
    if (!result?.success) throw new OrderWorkflowError(result?.message ?? 'No fue posible reordenar.', result?.errors?.[0]?.type ?? null)
  }, 'No fue posible reordenar.'), [guard, reorderMutation])

  return {
    saveWorkflow, createStatus, updateStatus, deleteStatus, reorderStatuses,
    loading: save.loading || create.loading || update.loading || remove.loading || reorder.loading
  }
}
