import type {
  ApolloError,
  MutationFunction,
  QueryResult
} from '@apollo/client'

/**
 * Role states.
 */
export enum StateRole {
  ACTIVE = 1,
  INACTIVE = 0
}

/**
 * Available permission actions.
 */
export type PermissionAction =
  | 'create'
  | 'read'
  | 'update'
  | 'delete'

/**
 * Permissions grouped by module or submodule view.
 */
export type RolePermissions = Record<
  string,
  PermissionAction[]
>

export const SUPERADMIN_ROLE = 'SUPERADMIN'

/**
 * Generic GraphQL validation error.
 */
export interface GraphQLErrorItem {
  path?: string | null
  message?: string | null
  type?: string | null
  context?: {
    limit?: number | null
    value?: string | number | null
    label?: string | null
    key?: string | null
  } | null
}

/**
 * Shared backend pagination contract.
 */
export interface Pagination {
  totalRecords: number
  totalPages: number
  currentPage: number
}

/**
 * Role entity returned by GraphQL.
 */
export interface Role {
  idRole: string
  idStore: string
  name: string
  priority: number | null
  description: string | null
  state: StateRole
  permissions: RolePermissions
  createdAt: string | null
  updatedAt: string | null
}

/**
 * Notification payload.
 */
export interface NotificationPayload {
  title: string
  description: string
  backgroundColor: 'error' | 'success' | 'warning'
}

export type SendNotification = (
  payload: NotificationPayload
) => void

/**
 * Shared mutation hook options.
 */
export interface RoleHookOptions {
  sendNotification?: SendNotification
  notifySuccess?: boolean
}

/**
 * Common response returned by the roles backend.
 */
export interface RoleResponse<T> {
  success: boolean | null
  message: string | null
  errors?: Array<GraphQLErrorItem | null> | null
  data: T | null
}

export interface PaginatedRoleResponse<T>
  extends RoleResponse<T> {
  pagination: Pagination | null
}

export interface RoleMutationResponse
  extends RoleResponse<Role> {
  affectedCount?: number | null
}

/* =====================================================
 * GET ROLES
 * ===================================================== */

export interface GetRolesResponse {
  getRoles: PaginatedRoleResponse<Role[]> | null
}

export interface GetRolesVars {
  idStore?: string
  search?: string
  max?: number
  page?: number
  fromDate?: string
  toDate?: string
  includeInactive?: boolean
}

export interface UseGetRolesParams extends GetRolesVars {
  skip?: boolean
  sendNotification?: SendNotification
}

export interface GetRolesQueryState {
  loading: boolean
  buttonLoading: boolean
  refreshing: boolean
  error?: ApolloError
  refetch: QueryResult<
    GetRolesResponse,
    GetRolesVars
  >['refetch']
  roles: Role[]
  pagination: Pagination | null
  totalRecords: number
  totalPages: number
  currentPage: number
}

export type UseGetRolesReturn = [
  NonNullable<GetRolesResponse['getRoles']> | undefined,
  GetRolesQueryState
]

/* =====================================================
 * GET ROLE
 * ===================================================== */

export interface GetRoleVars {
  idRole?: string
  name?: string
}

export interface GetRoleResponse {
  getRole: Role
}

export interface UseGetRoleParams extends GetRoleVars {
  skip?: boolean
  sendNotification?: SendNotification
}

/* =====================================================
 * CREATE ROLE
 * ===================================================== */

export interface CreateRoleInput {
  name: string
  priority?: number | null
  description?: string | null
  permissions: RolePermissions
}

export interface CreateRoleVars {
  input: CreateRoleInput
}

export interface CreateRoleResponse {
  createRoleMutation: RoleMutationResponse
}

export type UseCreateRoleParams = RoleHookOptions

export type UseCreateRoleReturn = [
  MutationFunction<CreateRoleResponse, CreateRoleVars>,
  RoleMutationState<RoleMutationResponse>
]

/* =====================================================
 * UPDATE ROLE
 * ===================================================== */

export interface UpdateRoleInput {
  name?: string
  description?: string | null
  permissions?: RolePermissions
}

export interface UpdateRoleVars {
  idRole: string
  input: UpdateRoleInput
}

export interface UpdateRoleResponse {
  updateRoleMutation: RoleMutationResponse
}

export type UseUpdateRoleReturn = [
  MutationFunction<UpdateRoleResponse, UpdateRoleVars>,
  RoleMutationState<RoleMutationResponse>
]

/* =====================================================
 * UPDATE PRIORITIES
 * ===================================================== */

export interface RolePriority {
  idRole: string
  priority: number
}

export interface UpdateRolesPriorityVars {
  roles: RolePriority[]
}

export interface UpdateRolesPriorityResponse {
  updateRolesPriority: RoleMutationResponse
}

/* =====================================================
 * REMOVE ROLES
 * ===================================================== */

export interface RemoveRolesVars {
  roleIds: string[]
}

export interface RemoveRolesResponse {
  removeRoles: RoleMutationResponse
}

/* =====================================================
 * SHARED MUTATION STATE
 * ===================================================== */

export interface RoleMutationState<T> {
  loading: boolean
  error?: ApolloError
  data: T | null
}
