
import { TABLE_SESSION_FIELDS } from './queries'

import type { TableOperationalStatus, TableSession } from './types'
import type { ApolloCache, Reference, StoreObject } from '@apollo/client'

const ACTIVE = new Set(['OPEN', 'PAYMENT_PENDING'])

const floorId = (cache: ApolloCache<unknown>, tableId: string): string | undefined =>
  cache.identify({ __typename: 'FloorTable', tableId })

/**
 * Operational status of a floor entry for a (possibly closed) session, keeping INACTIVE tables inactive.
 * @param tableState
 * @param session
 * @returns The operational status.
 */
export const derivedStatus = (tableState: number, session: Pick<TableSession, 'status'> | null): TableOperationalStatus => {
  if (Number(tableState) === 0) return 'INACTIVE'
  if (!session || !ACTIVE.has(session.status)) return 'AVAILABLE'

  return session.status === 'PAYMENT_PENDING' ? 'PAYMENT_PENDING' : 'OCCUPIED'
}

/**
 * Writes a session CONFIRMED by the backend (mutation result or refetch) and points
 * the floor at it, without refetching the floor:
 * - older versions than the cached one are ignored (out-of-order events / responses),
 * - a closed or cancelled session frees its table,
 * - a transferred session frees its previous table.
 * Returns false when the update was stale and ignored.
 * @param cache
 * @param session
 * @param previousTableId
 * @returns False when the update was stale and ignored.
 */
export function applySessionToFloor (cache: ApolloCache<unknown>, session: TableSession, previousTableId?: string | null): boolean {
  const sessionKey = cache.identify({ __typename: 'TableSession', sessionId: session.sessionId })
  const cachedVersion = sessionKey
    ? cache.readFragment<{ version: number }>({ id: sessionKey, fragment: TABLE_SESSION_FIELDS, fragmentName: 'TableSessionFields' })?.version
    : undefined
  if (typeof cachedVersion === 'number' && cachedVersion > session.version) return false

  const ref = cache.writeFragment({
    data: { __typename: 'TableSession', ...session },
    fragment: TABLE_SESSION_FIELDS,
    fragmentName: 'TableSessionFields'
  })
  const active = ACTIVE.has(session.status)

  if (previousTableId && previousTableId !== session.tableId) release(cache, previousTableId, session.sessionId)

  const id = floorId(cache, session.tableId)
  if (id) {
    cache.modify({
      id,
      fields: {
        session: (current: Reference | null, { readField }) => {
          if (active) return ref ?? current
          // Only free the table if it still points at THIS session.
          return current && readField('sessionId', current) === session.sessionId ? null : current
        },
        status: (current: TableOperationalStatus, { readField }) => {
          const tableState = Number(readField('tableState') ?? 1)
          const pointed = readField<Reference | null>('session')
          if (!active && pointed && readField('sessionId', pointed) !== session.sessionId) return current

          return derivedStatus(tableState, active ? session : null)
        }
      }
    })
  }

  return true
}

/**
 * Frees a floor entry that still shows `sessionId` (e.g. after a transfer).
 * @param cache
 * @param tableId
 * @param sessionId
 */
function release (cache: ApolloCache<unknown>, tableId: string, sessionId: string): void {
  const id = floorId(cache, tableId)
  if (!id) return
  cache.modify({
    id,
    fields: {
      session: (current: Reference | StoreObject | null, { readField }) =>
        current && readField('sessionId', current as Reference) === sessionId ? null : current,
      status: (current: TableOperationalStatus, { readField }) => {
        const pointed = readField<Reference | null>('session')
        if (pointed && readField('sessionId', pointed) !== sessionId) return current

        return derivedStatus(Number(readField('tableState') ?? 1), null)
      }
    }
  })
}
