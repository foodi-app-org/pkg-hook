import { gql, useMutation } from '@apollo/client'
import { useState } from 'react'

import { TABLE_FLOOR } from '../useTableSessions/queries'

import { STORE_TABLES_QUERY } from './queries'

import type { SendNotificationFn } from 'typesdefs'

const TABLE_FIELDS = 'tableId tableName seats section tableState createdAt updatedAt'
const ERROR_FIELDS = 'success message code errors { message path type }'

export const STORE_TABLES_CREATE = gql`
  mutation storeTablesCreate($tables: [StoreTableDraftInput!]!) {
    storeTablesCreate(tables: $tables) { ${ERROR_FIELDS} data { ${TABLE_FIELDS} } }
  }
`
export const UPDATE_STORE_TABLE = gql`
  mutation updateStoreTable($tableId: ID!, $tableName: String, $seats: Int, $section: String, $active: Boolean) {
    updateStoreTable(tableId: $tableId, tableName: $tableName, seats: $seats, section: $section, active: $active) { ${ERROR_FIELDS} data { ${TABLE_FIELDS} } }
  }
`

export interface StoreTableDraft { tableName: string; seats: number; section?: string | null }
export interface StoreTableChanges { tableId: string; tableName?: string; seats?: number; section?: string; active?: boolean }
export interface StoreTableResult {
  success: boolean
  message: string
  code?: string | null
  /** Field → message (tableName, seats, section) for inline errors. */
  fieldErrors: Record<string, string>
}

interface RawResult { success?: boolean; message?: string; code?: string | null; errors?: Array<{ message?: string; path?: string[] | string | null }> | null }

/**
 * Normalizes the GraphQL payload: field errors keyed by field name.
 * @param raw - Mutation payload.
 * @returns Result for the UI.
 */
export const toStoreTableResult = (raw: RawResult | null | undefined): StoreTableResult => {
  const fieldErrors: Record<string, string> = {}
  for (const error of raw?.errors ?? []) {
    const path = Array.isArray(error?.path) ? error.path[0] : error?.path
    if (typeof path === 'string' && typeof error?.message === 'string') fieldErrors[path] = error.message
  }

  return {
    success: raw?.success === true,
    message: raw?.message ?? 'No fue posible guardar la mesa',
    code: raw?.code ?? null,
    fieldErrors
  }
}

/**
 * Table catalog: create (one or many, all-or-none) and edit / activate / deactivate.
 * After each change the table list and the floor (Salón) are refetched; other devices
 * reload theirs through the realtime TABLE_CATALOG_CHANGED event.
 * @param root0 - Options.
 * @param root0.sendNotification - Toast function.
 * @returns Actions and pending state.
 */
export const useStoreTableManager = ({ sendNotification = () => {} }: { sendNotification?: SendNotificationFn } = {}) => {
  const [pending, setPending] = useState(false)
  const refetchQueries = [{ query: STORE_TABLES_QUERY }, { query: TABLE_FLOOR }]
  const [createMutation] = useMutation(STORE_TABLES_CREATE, { refetchQueries, awaitRefetchQueries: true })
  const [updateMutation] = useMutation(UPDATE_STORE_TABLE, { refetchQueries, awaitRefetchQueries: true })

  const run = async (call: () => Promise<RawResult | null | undefined>, notifyFieldErrors = false): Promise<StoreTableResult> => {
    setPending(true)
    try {
      const result = toStoreTableResult(await call())
      // Field errors are shown next to the input; everything else as a toast.
      if (result.success || notifyFieldErrors || Object.keys(result.fieldErrors).length === 0) {
        sendNotification({
          backgroundColor: result.success ? 'success' : 'error',
          title: result.success ? 'Mesas' : 'No se pudo guardar',
          description: result.message
        })
      }

      return result
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error de conexión'
      sendNotification({ backgroundColor: 'error', title: 'No se pudo guardar', description: message })

      return { success: false, message, code: 'NETWORK', fieldErrors: {} }
    } finally {
      setPending(false)
    }
  }

  const createTables = async (tables: StoreTableDraft[]): Promise<StoreTableResult> =>
    run(async () => (await createMutation({ variables: { tables } })).data?.storeTablesCreate, tables.length > 1)

  const updateTable = async ({ tableId, ...changes }: StoreTableChanges): Promise<StoreTableResult> =>
    run(async () => (await updateMutation({ variables: { tableId, ...changes } })).data?.updateStoreTable)

  return { createTables, updateTable, pending }
}
