import { gql, useQuery, useSubscription } from '@apollo/client'
import { useCallback, useMemo } from 'react'

/** Mirrors the backend catalog; `read_all` = visibility scope over other employees' tabs/orders. */
export type PermissionAction = 'read' | 'create' | 'update' | 'delete' | 'approve' | 'cancel' | 'export' | 'read_all'

export type PermissionMap = Record<string, PermissionAction[]>

export interface MyAccess {
  idStore: string
  isOwner: boolean
  role: { idRole: string | null, name: string } | null
  permissions: PermissionMap
}

export interface PermissionViewDefinition {
  view: string
  label: string
  actions: PermissionAction[]
}

export type OperationKind = 'public' | 'authenticated' | 'account' | 'member' | 'permission' | 'owner' | 'deny'

export interface OperationPolicyView {
  name: string
  type: 'QUERY' | 'MUTATION'
  kind: OperationKind
  /** "view.action" grants; one is enough. */
  anyOf: string[]
}

export interface PermissionCatalog {
  actions: PermissionAction[]
  actionLabels: Record<PermissionAction, string>
  views: PermissionViewDefinition[]
  operations: OperationPolicyView[]
}

export type OperationDecision = 'allow' | 'deny' | 'unknown'

/**
 * Same decision the backend authorization layer makes for a root operation.
 * `unknown`: the backend does not declare it (other services, @client fields)
 * — callers must not block those.
 * @param policy Política de la operación.
 * @param access Acceso efectivo del usuario.
 * @returns Decisión de acceso para la operación.
 */
export const evaluateOperation = (
  policy: OperationPolicyView | undefined,
  access: Pick<MyAccess, 'isOwner' | 'permissions'> | null
): OperationDecision => {
  if (!policy) return 'unknown'

  switch (policy.kind) {
    case 'public':
    case 'authenticated':
    case 'account':
      return 'allow'
    case 'deny':
      return 'deny'
    case 'member':
      return access ? 'allow' : 'deny'
    case 'owner':
      return access?.isOwner ? 'allow' : 'deny'
    case 'permission': {
      if (!access) return 'deny'
      if (access.isOwner) return 'allow'
      return policy.anyOf.some(grant => {
        const [view, action] = grant.split('.')
        return Boolean(access.permissions?.[view]?.includes(action as PermissionAction))
      }) ? 'allow' : 'deny'
    }
    default:
      return 'unknown'
  }
}

/**
 * Index by "QUERY:name" / "MUTATION:name".
 * @param operations Políticas de operación.
 * @returns Mapa indexado por tipo y nombre.
 */
export const indexOperationPolicies = (operations: OperationPolicyView[] = []): Map<string, OperationPolicyView> =>
  new Map(operations.map(policy => [`${policy.type}:${policy.name}`, policy]))

export const GET_MY_ACCESS = gql`
  query myAccess {
    myAccess {
      idStore
      isOwner
      role { idRole name }
      permissions
    }
  }
`

export const GET_MY_STORES = gql`
  query myStores {
    myStores { idStore storeName isOwner }
  }
`

export const GET_PERMISSION_CATALOG_RBAC = gql`
  query permissionCatalog {
    permissionCatalog {
      actions
      actionLabels
      views { view label actions }
      operations { name type kind anyOf }
    }
  }
`

/**
 * Effective permissions of the session user in the active store.
 * Authorization is enforced by the backend; this hook only drives the UI
 * (routes, buttons, components). Deny by default while loading.
 * @param root0 Opciones del hook.
 * @param root0.skip Omite la consulta.
 * @returns Permisos efectivos y estado de la consulta.
 */
export const useMyAccess = ({ skip = false }: { skip?: boolean } = {}) => {
  const { data, loading, error, refetch } = useQuery<{ myAccess: MyAccess | null }>(GET_MY_ACCESS, {
    skip,
    fetchPolicy: 'cache-and-network'
  })

  const access = data?.myAccess ?? null

  const can = useCallback((view: string, action: PermissionAction = 'read'): boolean => {
    if (!access) return false
    if (access.isOwner) return true
    return Boolean(access.permissions?.[view]?.includes(action))
  }, [access])

  return { access, loading, error, refetch, can }
}

export const useMyStores = ({ skip = false }: { skip?: boolean } = {}) => {
  const { data, loading, error, refetch } = useQuery<{ myStores: Array<{ idStore: string, storeName: string, isOwner: boolean }> }>(
    GET_MY_STORES,
    { skip, fetchPolicy: 'cache-and-network' }
  )
  return { stores: data?.myStores ?? [], loading, error, refetch }
}

export const useRbacPermissionCatalog = ({ skip = false }: { skip?: boolean } = {}) => {
  const { data, loading, error, refetch } = useQuery<{ permissionCatalog: PermissionCatalog }>(
    GET_PERMISSION_CATALOG_RBAC,
    { skip, fetchPolicy: 'cache-first' }
  )
  const catalog = data?.permissionCatalog ?? null
  const views = useMemo(() => catalog?.views ?? [], [catalog])
  const operations = useMemo(() => indexOperationPolicies(catalog?.operations ?? []), [catalog])
  return { catalog, views, operations, loading, error, refetch }
}

export interface AccessChangedEvent {
  idStore: string
  /** REVOKED: end the session now. CHANGED: reload permissions. */
  kind: 'REVOKED' | 'CHANGED'
  reason: string
  message: string
  at: string
}

export const ACCESS_CHANGED_SUBSCRIPTION = gql`
  subscription accessChanged($storeId: String!) {
    accessChanged(storeId: $storeId) { idStore kind reason message at }
  }
`

export const GET_MY_ACCESS_STATUS = gql`
  query myAccessStatus { myAccessStatus }
`

/**
 * Listens to membership changes of the session user in the active store
 * (suspended, removed, role changed) over the backend WebSocket.
 * @param root0 Opciones del hook.
 * @param root0.idStore Comercio activo.
 * @param root0.onEvent Se llama con cada evento de membresía.
 */
export const useAccessRealtime = ({
  idStore,
  onEvent
}: {
  idStore?: string | null
  onEvent: (event: AccessChangedEvent) => void
}) => {
  useSubscription<{ accessChanged: AccessChangedEvent }>(ACCESS_CHANGED_SUBSCRIPTION, {
    skip: !idStore,
    variables: { storeId: idStore ?? '' },
    context: { clientName: 'BACKEND_REALTIME' },
    shouldResubscribe: true,
    onData: ({ data }) => {
      const event = data.data?.accessChanged
      // A revoked device concerns this browser whatever store it is working in (the server already
      // matched the device), not only the active store.
      if (event && (event.idStore === idStore || event.reason === 'DEVICE_REVOKED')) onEvent(event)
    }
  })
}

export const useMyAccessStatus = ({ skip = false }: { skip?: boolean } = {}) => {
  const { data, loading, error, refetch } = useQuery<{ myAccessStatus: string }>(GET_MY_ACCESS_STATUS, {
    skip,
    fetchPolicy: 'network-only'
  })
  return { status: data?.myAccessStatus ?? null, loading, error, refetch }
}
