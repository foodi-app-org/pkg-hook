import { gql, useApolloClient, useMutation, useQuery } from '@apollo/client'
import { useCallback, useEffect, useRef, useState } from 'react'

import { INVENTORY_AVAILABILITY } from '../useInventoryAvailability'

const locatorQuery = (includeMetadata: boolean) => gql`
  query inventoryCommitmentLocator($unitType: String!, $unitId: ID!) {
    inventoryCommitmentLocator(unitType: $unitType, unitId: $unitId) {
      unitType
      unitId
      onHand
      reserved
      ${includeMetadata ? 'held' : ''}
      available
      managed
      inconsistent
      totalOutstanding
      deniedOutstanding
      viewerIsSuperAdmin
      viewerHasFullAccess
      entries {
        key
        source
        outstanding
        since
        access
        reason
        anomaly
        detail {
          tableId
          tableName
          sessionId
          ticket
          customerName
          reference
          status
          ${includeMetadata ? 'createdAt updatedAt channel' : ''}
          handlers { userId name }
        }
      }
    }
  }
`

export const INVENTORY_COMMITMENT_LOCATOR = locatorQuery(true)
const LEGACY_COMMITMENT_LOCATOR = locatorQuery(false)

export const isUnsupportedLocatorMetadata = (error: unknown): boolean => {
  const failure = error as {
    graphQLErrors?: ReadonlyArray<{ message?: string }>;
    networkError?: { result?: { errors?: ReadonlyArray<{ message?: string }> } };
  } | null | undefined
  const errors = [...(failure?.graphQLErrors ?? []), ...(failure?.networkError?.result?.errors ?? [])]
  return errors.length > 0 && errors.every(({ message }) =>
    /Cannot query field "((createdAt|updatedAt|channel)" on type "InventoryCommitmentLocationDetail"|held" on type "InventoryCommitmentLocator")/.test(message ?? '')
  )
}

/** Frees reservations of anomalous origins of one unit (dryRun = preview only). Full scope required. */
export const RELEASE_ANOMALOUS_COMMITMENTS = gql`
  mutation releaseAnomalousCommitments($input: ReleaseAnomalousCommitmentsInput!) {
    releaseAnomalousCommitments(input: $input) {
      success message code dryRun released
      origins { source anomaly outstanding }
    }
  }
`

export interface ReleaseAnomaliesResult {
  success: boolean
  message: string
  code: string | null
  dryRun: boolean
  released: number
  origins: Array<{ source: string, anomaly: string, outstanding: number }>
}

export type CommitmentLocationSource = 'TABLE' | 'WAITLIST'
export type CommitmentLocationAccess = 'ALLOWED' | 'DENIED'
export type CommitmentLocationReason = 'HANDLER' | 'CREATOR' | 'FULL_ACCESS' | 'OTHER_HANDLER' | 'UNKNOWN_HANDLER' | 'ANOMALY_REVIEW'
export type CommitmentLocationAnomaly =
  | 'ORPHAN_RESERVATION'
  | 'CLOSED_TABLE_WITH_ACTIVE_RESERVATIONS'
  | 'COMPLETED_SALE_WITH_ACTIVE_RESERVATIONS'
  | 'INVALID_RESERVATION_REFERENCE'
  | 'UNKNOWN_OWNER'

export interface CommitmentLocation {
  key: string
  source: CommitmentLocationSource
  outstanding: number
  since: string
  access: CommitmentLocationAccess
  reason: CommitmentLocationReason
  /** Reservation without a live origin: administrative review (never shown as a normal origin). */
  anomaly: CommitmentLocationAnomaly | null
  /** Null when DENIED: the server never sends what the viewer may not see. */
  detail: {
    tableId: string | null
    tableName: string | null
    sessionId: string
    ticket: string | null
    customerName: string | null
    reference: string | null
    status: string | null
    createdAt?: string | null
    updatedAt?: string | null
    channel?: string | null
    handlers: Array<{ userId: string; name: string | null }>
  } | null
}

export interface CommitmentLocator {
  unitType: string
  unitId: string
  /** Physical / committed / onHand − reserved (not clamped: negative = inconsistent). */
  onHand: number
  reserved: number
  /** Apartadas por daño o vencimiento: no están en `reserved` y ya se restaron de `available`. */
  held?: number
  available: number
  managed: boolean
  inconsistent: boolean
  totalOutstanding: number
  deniedOutstanding: number
  viewerIsSuperAdmin: boolean
  viewerHasFullAccess: boolean
  entries: CommitmentLocation[]
}

export interface LocatorRevisionState {
  skip: boolean
  unitId?: string | null
  unitType: string
  revision?: string | number | null
}

/**
 * Refetch only when the revision changes while the same unit stays open. Opening (skip -> open) or
 * switching unit already triggers the automatic network-only fetch, so refetching there would double it.
 * @param prev - State at the previous effect run.
 * @param next - Current state.
 * @returns Whether to call refetch.
 */
export const shouldRefetchOnRevision = (prev: LocatorRevisionState, next: LocatorRevisionState): boolean =>
  !next.skip &&
  prev.unitId === next.unitId && prev.unitType === next.unitType &&
  prev.revision !== next.revision

/**
 * Whether an inventory availability event concerns the open locator: a resync (READY, after a
 * reconnection) or a change of its unit (quantities, transfers or handler changes of its tabs).
 * @param event - Availability event.
 * @param event.kind - READY or CHANGE.
 * @param event.units - Units the event changed.
 * @param unit - Unit of the open locator.
 * @param unit.unitType - PRODUCT or EXTRA.
 * @param unit.unitId - Product or extra id.
 * @returns Whether to refetch.
 */
export const shouldRefetchOnEvent = (
  event: { kind: string, units: ReadonlyArray<{ unitType: string, unitId: string }> },
  unit: { unitType: string, unitId: string }
): boolean => event.kind === 'READY' || event.units.some(item => item.unitType === unit.unitType && item.unitId === unit.unitId)

/**
 * Where the committed units ("N en pedidos") of a product/extra are. Access is decided by the
 * server on every request (handler of the tab / waitlist sale, or superadmin).
 * Always hits the network when opened; `revision` (e.g. reserved units + waitlist signature,
 * kept live by the realtime subscriptions) triggers a refetch while it stays open.
 * @param root0 - Options.
 * @param root0.unitId - Product (or extra) id; null closes it.
 * @param root0.unitType - PRODUCT (default) or EXTRA.
 * @param root0.storeId - Store of the session; enables the locator's own realtime subscription.
 * @param root0.revision - Changes when the committed state may have changed.
 * @returns Locator data, loading, error and refetch.
 */
export const useInventoryCommitmentLocator = ({ unitId, unitType = 'PRODUCT', revision, storeId }: {
  unitId?: string | null
  unitType?: 'PRODUCT' | 'EXTRA'
  revision?: string | number | null
  /** With the store, the open locator listens to inventory events itself (transfers/assignments included). */
  storeId?: string | null
}) => {
  const skip = !unitId
  const [legacy, setLegacy] = useState(false)
  const document = legacy ? LEGACY_COMMITMENT_LOCATOR : INVENTORY_COMMITMENT_LOCATOR
  const { data, loading, error, refetch } = useQuery<{ inventoryCommitmentLocator: CommitmentLocator }>(document, {
    variables: { unitType, unitId: unitId ?? '' },
    skip,
    fetchPolicy: 'network-only',
    notifyOnNetworkStatusChange: true
  })

  const retryWithoutMetadata = !legacy && isUnsupportedLocatorMetadata(error)
  useEffect(() => {
    if (retryWithoutMetadata) setLegacy(true)
  }, [retryWithoutMetadata])

  const last = useRef<LocatorRevisionState>({ skip, unitId, unitType, revision })
  useEffect(() => {
    const prev = last.current
    last.current = { skip, unitId, unitType, revision }
    if (!shouldRefetchOnRevision(prev, last.current)) return
    void refetch().catch(() => undefined)
  }, [revision, skip, unitId, unitType, refetch])

  // Own realtime while open: any availability event that touches THIS unit (or a resync after a
  // reconnection) refetches once, debounced and deduplicated by eventId. It does not depend on the
  // layout-wide subscription (mounted only with some permissions) and it closes with the modal.
  const client = useApolloClient()
  const refetchRef = useRef(refetch)
  refetchRef.current = refetch
  useEffect(() => {
    if (skip || !storeId || !unitId) return undefined
    const seen = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | null = null
    const subscription = client.subscribe<{ inventoryAvailability: { eventId: string, kind: string, storeId: string, units: Array<{ unitType: string, unitId: string }> } }>({
      query: INVENTORY_AVAILABILITY,
      variables: { storeId }
    }).subscribe({
      next: ({ data: event }) => {
        const payload = event?.inventoryAvailability
        if (!payload || payload.storeId !== storeId || seen.has(payload.eventId)) return
        seen.add(payload.eventId)
        if (!shouldRefetchOnEvent(payload, { unitType, unitId })) return
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => { void refetchRef.current().catch(() => undefined) }, 150)
      },
      // A denied/ended stream is not retried here: the manual "Actualizar" and `revision` still work.
      error: () => undefined
    })

    return () => {
      if (timer) clearTimeout(timer)
      subscription.unsubscribe()
    }
  }, [client, skip, storeId, unitId, unitType])

  const [releaseMutation, { loading: releasing }] = useMutation<{ releaseAnomalousCommitments: ReleaseAnomaliesResult }>(RELEASE_ANOMALOUS_COMMITMENTS)
  /** dryRun=true previews; false releases and refetches the locator. Network errors resolve as a failed result. */
  const releaseAnomalies = useCallback(async (dryRun: boolean): Promise<ReleaseAnomaliesResult> => {
    const failed = (message: string): ReleaseAnomaliesResult => ({ success: false, message, code: null, dryRun, released: 0, origins: [] })
    if (!unitId) return failed('Sin producto seleccionado.')
    try {
      const { data: result } = await releaseMutation({ variables: { input: { unitType, unitId, dryRun } } })
      const value = result?.releaseAnomalousCommitments ?? failed('No fue posible revisar las reservas.')
      if (value.success && !dryRun) await refetchRef.current().catch(() => undefined)
      return value
    } catch {
      return failed('No fue posible revisar las reservas. Intenta de nuevo.')
    }
  }, [releaseMutation, unitId, unitType])

  return {
    releaseAnomalies,
    releasing,
    locator: skip ? null : data?.inventoryCommitmentLocator ?? null,
    loading: !skip && (loading || retryWithoutMetadata),
    error: skip || retryWithoutMetadata ? undefined : error,
    refetch: async () => { if (!skip) await refetch() }
  }
}
