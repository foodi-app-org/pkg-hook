import { gql, useMutation, useQuery } from '@apollo/client'

export type EmployeeStatus = 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'REVOKED'
export type InvitationChannel = 'EMAIL' | 'WHATSAPP' | 'LOCAL'
export type InvitationSender = 'USER' | 'STORE'

export interface EmployeeInvitation {
  idInvitation: string
  channel: InvitationChannel
  senderType: string
  recipient: string
  status: string
  error: string | null
  sentAt: string | null
  expiresAt: string
  acceptedAt: string | null
  createdAt: string | null
}

export interface EmployeeInvitationQuota {
  limit: number
  used: number
  remaining: number
  /** ISO date when the next send becomes possible; null while there are sends left. */
  nextAvailableAt: string | null
}

export interface EmployeeMember {
  eId: string
  name: string | null
  email: string | null
  phone: string | null
  status: EmployeeStatus
  isOwner: boolean
  isSelf: boolean
  role: { idRole: string, name: string } | null
  acceptedAt: string | null
  createdAt: string | null
  lastInvitation: EmployeeInvitation | null
  /** Sends to this person inside the last hour. Absent on servers that predate the field. */
  invitationQuota?: EmployeeInvitationQuota | null
  /** Active retry locks (password attempts / WhatsApp recovery codes). Google is never locked. */
  accessLocks: EmployeeAccessLock[]
}

export type EmployeeAccessLockReason = 'PASSWORD_ATTEMPTS' | 'RECOVERY_CODES'

export interface EmployeeAccessLock {
  reason: EmployeeAccessLockReason
  /** ISO date when the person can try again. */
  retryAt: string
}

export interface InvitationDelivery {
  channel: InvitationChannel
  senderType: string
  /** REVOKED / ACCEPTED: the invitation was replaced, revoked or accepted before it could be sent. */
  status: 'SENT' | 'FAILED' | 'REVOKED' | 'ACCEPTED'
  error: string | null
  inviteUrl: string
  expiresAt: string
}

const INVITATION_FIELDS = `
  idInvitation channel senderType recipient status error sentAt expiresAt acceptedAt createdAt
`

const DELIVERY_FIELDS = 'channel senderType status error inviteUrl expiresAt'

export const GET_EMPLOYEE_MEMBERS = gql`
  query employees($search: String, $status: EmployeeStatus, $page: Int, $max: Int) {
    employees(search: $search, status: $status, page: $page, max: $max) {
      data {
        eId name email phone status isOwner isSelf acceptedAt createdAt
        role { idRole name }
        lastInvitation { ${INVITATION_FIELDS} }
        invitationQuota { limit used remaining nextAvailableAt }
        accessLocks { reason retryAt }
      }
      pagination { totalRecords totalPages currentPage }
    }
  }
`

export const GET_EMPLOYEE_INVITATIONS = gql`
  query employeeInvitations($eId: ID) {
    employeeInvitations(eId: $eId) { ${INVITATION_FIELDS} }
  }
`

export const INVITE_EMPLOYEE = gql`
  mutation inviteEmployee($input: InviteEmployeeInput!) {
    inviteEmployee(input: $input) {
      success message eId
      delivery { ${DELIVERY_FIELDS} }
    }
  }
`

export const RESEND_EMPLOYEE_INVITATION = gql`
  mutation resendEmployeeInvitation($eId: ID!, $channel: InvitationChannel!, $sender: InvitationSender, $phone: String) {
    resendEmployeeInvitation(eId: $eId, channel: $channel, sender: $sender, phone: $phone) { ${DELIVERY_FIELDS} }
  }
`

export const REVOKE_EMPLOYEE_INVITATION = gql`
  mutation revokeEmployeeInvitation($eId: ID!) {
    revokeEmployeeInvitation(eId: $eId) { success affectedCount }
  }
`

export const UPDATE_EMPLOYEE_ROLE = gql`
  mutation updateEmployeeRole($eId: ID!, $idRole: ID!) {
    updateEmployeeRole(eId: $eId, idRole: $idRole) { eId role { idRole name } }
  }
`

export const SUSPEND_EMPLOYEES = gql`
  mutation suspendEmployees($eIds: [ID!]!) { suspendEmployees(eIds: $eIds) { success affectedCount } }
`

export const REACTIVATE_EMPLOYEES = gql`
  mutation reactivateEmployees($eIds: [ID!]!) { reactivateEmployees(eIds: $eIds) { success affectedCount } }
`

export const UNLOCK_EMPLOYEE_ACCESS = gql`
  mutation unlockEmployeeAccess($eId: ID!) { unlockEmployeeAccess(eId: $eId) { success affectedCount } }
`

export const REMOVE_EMPLOYEES = gql`
  mutation removeEmployees($eIds: [ID!]!) { removeEmployees(eIds: $eIds) { success affectedCount } }
`

export const GET_INVITATION_PREVIEW = gql`
  query employeeInvitationPreview($token: String!) {
    employeeInvitationPreview(token: $token) {
      storeName roleName employeeName email expiresAt status accountExists sessionMatches
    }
  }
`

export const ACCEPT_EMPLOYEE_INVITATION = gql`
  mutation acceptEmployeeInvitation($token: String!, $password: String, $name: String) {
    acceptEmployeeInvitation(token: $token, password: $password, name: $name) {
      success email idStore storeName
    }
  }
`

const REFETCH = ['employees', 'employeeInvitations']

export const useEmployeeMembers = (variables: {
  search?: string
  status?: EmployeeStatus
  page?: number
  max?: number
  skip?: boolean
} = {}) => {
  const { skip = false, ...vars } = variables
  const { data, loading, error, refetch } = useQuery<{
    employees: { data: EmployeeMember[], pagination: { totalRecords: number, totalPages: number, currentPage: number } }
  }>(GET_EMPLOYEE_MEMBERS, {
    skip,
    variables: vars,
    fetchPolicy: 'cache-and-network',
    notifyOnNetworkStatusChange: true
  })

  return {
    employees: data?.employees?.data ?? [],
    pagination: data?.employees?.pagination ?? { totalRecords: 0, totalPages: 1, currentPage: 1 },
    loading,
    error,
    refetch
  }
}

export const useEmployeeInvitations = (eId?: string | null, skip = false) => {
  const { data, loading, error, refetch } = useQuery<{ employeeInvitations: EmployeeInvitation[] }>(
    GET_EMPLOYEE_INVITATIONS,
    { variables: { eId }, skip: skip || !eId, fetchPolicy: 'network-only' }
  )
  return { invitations: data?.employeeInvitations ?? [], loading, error, refetch }
}

/**
 * Employee administration mutations. Errors are thrown so the caller can
 * show the backend message (permissions, assignment rules, sender status).
 * @returns Acciones de administración de empleados.
 */
export const useEmployeeActions = () => {
  // errorPolicy none: Apollo throws the backend error instead of resolving data: null.
  const options = { refetchQueries: REFETCH, awaitRefetchQueries: true, errorPolicy: 'none' as const }

  const [inviteMutation, inviteState] = useMutation(INVITE_EMPLOYEE, options)
  const [resendMutation, resendState] = useMutation(RESEND_EMPLOYEE_INVITATION, options)
  const [revokeMutation, revokeState] = useMutation(REVOKE_EMPLOYEE_INVITATION, options)
  const [roleMutation, roleState] = useMutation(UPDATE_EMPLOYEE_ROLE, options)
  const [suspendMutation, suspendState] = useMutation(SUSPEND_EMPLOYEES, options)
  const [reactivateMutation, reactivateState] = useMutation(REACTIVATE_EMPLOYEES, options)
  const [removeMutation, removeState] = useMutation(REMOVE_EMPLOYEES, options)
  const [unlockMutation, unlockState] = useMutation(UNLOCK_EMPLOYEE_ACCESS, options)

  return {
    invite: async (input: {
      name: string
      email: string
      phone?: string | null
      idRole: string
      channel: InvitationChannel
      sender?: InvitationSender | null
    }): Promise<{ eId: string, message: string, delivery: InvitationDelivery }> => {
      const { data, errors } = await inviteMutation({ variables: { input } })
      if (!data?.inviteEmployee) throw new Error(errors?.[0]?.message ?? 'No fue posible invitar al empleado.')
      return data.inviteEmployee
    },
    resend: async (
      eId: string,
      channel: InvitationChannel,
      sender?: InvitationSender | null,
      phone?: string | null
    ): Promise<InvitationDelivery> => {
      const { data, errors } = await resendMutation({ variables: { eId, channel, sender, phone: phone || null } })
      if (!data?.resendEmployeeInvitation) throw new Error(errors?.[0]?.message ?? 'No fue posible reenviar la invitación.')
      return data.resendEmployeeInvitation
    },
    revoke: async (eId: string) => (await revokeMutation({ variables: { eId } })).data.revokeEmployeeInvitation,
    updateRole: async (eId: string, idRole: string) => (await roleMutation({ variables: { eId, idRole } })).data.updateEmployeeRole,
    suspend: async (eIds: string[]) => (await suspendMutation({ variables: { eIds } })).data.suspendEmployees,
    reactivate: async (eIds: string[]) => (await reactivateMutation({ variables: { eIds } })).data.reactivateEmployees,
    remove: async (eIds: string[]) => (await removeMutation({ variables: { eIds } })).data.removeEmployees,
    /**
     * Owner only: clears the employee's retry counters.
     * @param eId Identificador del empleado.
     * @returns Resultado del desbloqueo.
     */
    unlockAccess: async (eId: string) => {
      const { data, errors } = await unlockMutation({ variables: { eId } })
      if (!data?.unlockEmployeeAccess) throw new Error(errors?.[0]?.message ?? 'No fue posible desbloquear el acceso.')
      return data.unlockEmployeeAccess
    },
    loading: [inviteState, resendState, revokeState, roleState, suspendState, reactivateState, removeState, unlockState]
      .some(state => state.loading),
    inviting: inviteState.loading || resendState.loading
  }
}

export const useInvitationPreview = (token?: string | null) => {
  const { data, loading, error, refetch } = useQuery<{
    employeeInvitationPreview: {
      storeName: string
      roleName: string
      employeeName: string
      email: string
      expiresAt: string
      status: string
      accountExists: boolean
      sessionMatches: boolean
    }
  }>(GET_INVITATION_PREVIEW, { variables: { token }, skip: !token, fetchPolicy: 'network-only' })

  return { preview: data?.employeeInvitationPreview ?? null, loading, error, refetch }
}

export const useAcceptInvitation = () => {
  const [mutate, state] = useMutation(ACCEPT_EMPLOYEE_INVITATION, { errorPolicy: 'none' })
  return {
    accept: async (token: string, password?: string | null, name?: string | null): Promise<{
      success: boolean
      email: string
      idStore: string
      storeName: string
    }> => {
      const { data, errors } = await mutate({ variables: { token, password, name } })
      if (!data?.acceptEmployeeInvitation) {
        throw new Error(errors?.[0]?.message ?? 'No fue posible aceptar la invitación.')
      }
      return data.acceptEmployeeInvitation
    },
    loading: state.loading
  }
}
