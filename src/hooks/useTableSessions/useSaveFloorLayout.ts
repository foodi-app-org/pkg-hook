import { useMutation } from '@apollo/client'
import { useState } from 'react'

import { SAVE_FLOOR_LAYOUT, TABLE_FLOOR } from './queries'

import type { FloorLayout } from './types'
import type { SendNotificationFn } from 'typesdefs'

/**
 * Saves the floor plan (position, rotation and chairs of each table), all or none.
 * The floor is refetched; other devices reload theirs via the realtime catalog event.
 * @param root0 - Options.
 * @param root0.sendNotification - Toast function.
 * @returns save(entries) and pending state.
 */
export const useSaveFloorLayout = ({ sendNotification = () => {} }: { sendNotification?: SendNotificationFn } = {}) => {
  const [pending, setPending] = useState(false)
  const [mutate] = useMutation(SAVE_FLOOR_LAYOUT, { refetchQueries: [{ query: TABLE_FLOOR }], awaitRefetchQueries: true })

  const save = async (tables: Array<{ tableId: string; layout: FloorLayout | null }>): Promise<boolean> => {
    if (tables.length === 0) return true
    setPending(true)
    try {
      const { data } = await mutate({ variables: { tables } })
      const result = data?.saveFloorLayout as { success?: boolean; message?: string } | undefined
      const success = result?.success === true
      sendNotification({
        backgroundColor: success ? 'success' : 'error',
        title: success ? 'Salón' : 'No se pudo guardar',
        description: result?.message ?? 'No fue posible guardar la distribución'
      })

      return success
    } catch (error) {
      sendNotification({ backgroundColor: 'error', title: 'No se pudo guardar', description: error instanceof Error ? error.message : 'Error de conexión' })

      return false
    } finally {
      setPending(false)
    }
  }

  return { save, pending }
}
