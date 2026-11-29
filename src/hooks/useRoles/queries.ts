import { gql } from '@apollo/client'

/**
 * Shared role fields.
 */
export const ROLE_FIELDS = gql`
  fragment RoleFields on Roles {
    idRole
    idStore
    name
    priority
    description
    state
    permissions
    createdAt
    updatedAt
  }
`

/* =====================================================
 * QUERIES
 * ===================================================== */

/**
 * Retrieves all roles with pagination and filters.
 */
export const GET_ALL_ROLES = gql`
  query getRoles(
    $idStore: ID
    $search: String
    $max: Int
    $page: Int
    $fromDate: DateTime
    $toDate: DateTime
    $includeInactive: Boolean
  ) {
    getRoles(
      idStore: $idStore
      search: $search
      max: $max
      page: $page
      fromDate: $fromDate
      toDate: $toDate
      includeInactive: $includeInactive
    ) {
      success
      message
      errors {
        path
        message
        type
        context {
          limit
          value
          label
          key
        }
      }
      pagination {
        totalRecords
        totalPages
        currentPage
      }
      data {
        ...RoleFields
      }
    }
  }

  ${ROLE_FIELDS}
`

/**
 * Retrieves a role by ID or name.
 */
export const GET_ROLE = gql`
  query getRole(
    $idRole: ID
    $name: String
  ) {
    getRole(
      idRole: $idRole
      name: $name
    ) {
      ...RoleFields
    }
  }

  ${ROLE_FIELDS}
`

/* =====================================================
 * MUTATIONS
 * ===================================================== */

/**
 * Creates a new custom role.
 */
export const CREATE_ROLE_MUTATION = gql`
  mutation createRoleMutation($input: IRole!) {
    createRoleMutation(input: $input) {
      success
      message
      errors {
        path
        message
        type
        context {
          limit
          value
          label
          key
        }
      }
      data {
        ...RoleFields
      }
    }
  }

  ${ROLE_FIELDS}
`

/**
 * Updates role information and permissions.
 */
export const UPDATE_ROLE_MUTATION = gql`
  mutation updateRoleMutation(
    $idRole: ID!
    $input: UpdateRoleInput!
  ) {
    updateRoleMutation(
      idRole: $idRole
      input: $input
    ) {
      success
      message
      affectedCount
      errors {
        path
        message
        type
        context {
          limit
          value
          label
          key
        }
      }
      data {
        ...RoleFields
      }
    }
  }

  ${ROLE_FIELDS}
`

/**
 * Updates multiple role priorities atomically.
 */
export const UPDATE_ROLES_PRIORITY = gql`
  mutation updateRolesPriority(
    $roles: [IParamsPriority!]!
  ) {
    updateRolesPriority(roles: $roles) {
      success
      message
      affectedCount
      errors {
        path
        message
        type
      }
    }
  }
`

/**
 * Logically removes multiple roles.
 */
export const REMOVE_ROLES_MUTATION = gql`
  mutation removeRoles($roleIds: [ID!]!) {
    removeRoles(roleIds: $roleIds) {
      success
      message
      affectedCount
      errors {
        path
        message
        type
      }
    }
  }
`
