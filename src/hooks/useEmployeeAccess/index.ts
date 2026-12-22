import { gql, useMutation, useQuery } from '@apollo/client'

export type EmployeeAccessStatus = 'GENERATED' | 'REDEEMED' | 'EXPIRED' | 'REVOKED'
export type EmployeeAccessMethod = 'SESSION' | 'PASSWORD' | 'EMAIL_CODE'

export interface EmployeeAccessState {
  codeId: string
  status: EmployeeAccessStatus
  expiresAt: string
  ttlSeconds: number
  claimed: boolean
  redeemedAt: string | null
  revokedAt: string | null
  sessionActive: boolean
  sessionExpiresAt: string | null
}

export interface GeneratedEmployeeAccess extends EmployeeAccessState {
  url: string
  employeeName: string
  roleName: string
  storeName: string
}

export interface EmployeeAccessPreview {
  status: EmployeeAccessStatus | 'INVALID'
  storeName: string
  roleName: string
  employeeName: string
  expiresAt: string | null
  sessionMatches: boolean
  sessionMismatch: boolean
  methods: { session: boolean, password: boolean, emailCode: boolean, whatsappCode: boolean }
  maskedEmail: string | null
  maskedPhone: string | null
  claimed: boolean
  /** The store requires paired devices and this one is not: pair it before continuing. */
  devicePairingRequired: boolean
}

/** Where the identity code is sent: verified e-mail or the WhatsApp the store registered. */
export type EmployeeAccessChallengeChannel = 'EMAIL' | 'WHATSAPP'

export interface RedeemEmployeeAccessResult {
  token: string
  expiresAt: string
  idStore: string
  storeName: string
  user: { id: string, email: string, name: string }
  hasPassword: boolean
  passwordSetupToken: string | null
}

const STATE_FIELDS = `
  codeId status expiresAt ttlSeconds claimed redeemedAt revokedAt sessionActive sessionExpiresAt
`

export const GENERATE_EMPLOYEE_ACCESS = gql`
  mutation generateEmployeeAccess($eId: ID!) {
    generateEmployeeAccess(eId: $eId) { ${STATE_FIELDS} url employeeName roleName storeName }
  }
`

export const REVOKE_EMPLOYEE_ACCESS = gql`
  mutation revokeEmployeeAccess($codeId: ID!) {
    revokeEmployeeAccess(codeId: $codeId) { ${STATE_FIELDS} }
  }
`

export const GET_EMPLOYEE_ACCESS_STATUS = gql`
  query employeeAccessStatus($codeId: ID!) {
    employeeAccessStatus(codeId: $codeId) { ${STATE_FIELDS} }
  }
`

export const GET_EMPLOYEE_ACCESS_PREVIEW = gql`
  query employeeAccessPreview($token: String!) {
    employeeAccessPreview(token: $token) {
      status storeName roleName employeeName expiresAt sessionMatches sessionMismatch
      methods { session password emailCode whatsappCode }
      maskedEmail maskedPhone claimed devicePairingRequired
    }
  }
`

export const START_EMPLOYEE_ACCESS_CHALLENGE = gql`
  mutation startEmployeeAccessChallenge($token: String!, $claim: String, $channel: EmployeeAccessChallengeChannel) {
    startEmployeeAccessChallenge(token: $token, claim: $claim, channel: $channel) { claim destination expiresAt channel }
  }
`

export const REDEEM_EMPLOYEE_ACCESS = gql`
  mutation redeemEmployeeAccess($input: RedeemEmployeeAccessInput!) {
    redeemEmployeeAccess(input: $input) {
      token expiresAt idStore storeName hasPassword passwordSetupToken
      user { id email name }
    }
  }
`

export const REQUEST_PASSWORD_SETUP_LINK = gql`
  mutation requestPasswordSetupLink {
    requestPasswordSetupLink { success message }
  }
`

const firstError = (errors: ReadonlyArray<{ message: string }> | undefined, fallback: string): Error =>
  new Error(errors?.[0]?.message ?? fallback)

// Admin: generate / revoke the temporary access QR of an employee.
export const useEmployeeAccessQr = () => {
  const [generateMutation, generateState] = useMutation(GENERATE_EMPLOYEE_ACCESS, { errorPolicy: 'all' })
  const [revokeMutation, revokeState] = useMutation(REVOKE_EMPLOYEE_ACCESS, { errorPolicy: 'all' })

  return {
    generate: async (eId: string): Promise<GeneratedEmployeeAccess> => {
      const { data, errors } = await generateMutation({ variables: { eId } })
      if (!data?.generateEmployeeAccess) throw firstError(errors, 'No fue posible generar el acceso temporal.')
      return data.generateEmployeeAccess
    },
    revoke: async (codeId: string): Promise<EmployeeAccessState> => {
      const { data, errors } = await revokeMutation({ variables: { codeId } })
      if (!data?.revokeEmployeeAccess) throw firstError(errors, 'No fue posible revocar el acceso.')
      return data.revokeEmployeeAccess
    },
    generating: generateState.loading,
    revoking: revokeState.loading
  }
}

// Admin: live status of a QR (polling survives socket drops). `offline`
// is true while the last refresh failed.
export const useEmployeeAccessStatus = (codeId?: string | null, { pollMs = 2000, active = true } = {}) => {
  const { data, error, loading, refetch } = useQuery<{ employeeAccessStatus: EmployeeAccessState }>(
    GET_EMPLOYEE_ACCESS_STATUS,
    {
      variables: { codeId },
      skip: !codeId,
      fetchPolicy: 'network-only',
      nextFetchPolicy: 'network-only',
      pollInterval: codeId && active ? pollMs : 0,
      notifyOnNetworkStatusChange: false,
      errorPolicy: 'all'
    }
  )

  return {
    state: data?.employeeAccessStatus ?? null,
    offline: Boolean(error?.networkError),
    error,
    loading,
    refetch
  }
}

// Employee: what the scanned QR is for and how identity can be proven.
export const useEmployeeAccessPreview = (token?: string | null) => {
  const { data, loading, error, refetch } = useQuery<{ employeeAccessPreview: EmployeeAccessPreview }>(
    GET_EMPLOYEE_ACCESS_PREVIEW,
    { variables: { token }, skip: !token, fetchPolicy: 'network-only', errorPolicy: 'all' }
  )
  return { preview: data?.employeeAccessPreview ?? null, loading, error, refetch }
}

// Employee: email challenge + redemption into a temporary session.
export const useEmployeeAccessRedemption = () => {
  const [challengeMutation, challengeState] = useMutation(START_EMPLOYEE_ACCESS_CHALLENGE, { errorPolicy: 'all' })
  const [redeemMutation, redeemState] = useMutation(REDEEM_EMPLOYEE_ACCESS, { errorPolicy: 'all' })

  return {
    startChallenge: async (
      token: string,
      claim?: string | null,
      channel: EmployeeAccessChallengeChannel = 'EMAIL'
    ): Promise<{ claim: string, destination: string, expiresAt: string, channel: EmployeeAccessChallengeChannel }> => {
      const { data, errors } = await challengeMutation({ variables: { token, claim: claim ?? null, channel } })
      if (!data?.startEmployeeAccessChallenge) throw firstError(errors, 'No pudimos enviar el código.')
      return data.startEmployeeAccessChallenge
    },
    redeem: async (input: {
      token: string
      method: EmployeeAccessMethod
      password?: string | null
      claim?: string | null
      code?: string | null
    }): Promise<RedeemEmployeeAccessResult> => {
      const { data, errors } = await redeemMutation({ variables: { input } })
      if (!data?.redeemEmployeeAccess) throw firstError(errors, 'No fue posible validar el acceso.')
      return data.redeemEmployeeAccess
    },
    sendingCode: challengeState.loading,
    redeeming: redeemState.loading
  }
}

// Sends a create/change password link to the signed-in user's own email.
export const useRequestPasswordSetupLink = () => {
  const [mutate, state] = useMutation(REQUEST_PASSWORD_SETUP_LINK, { errorPolicy: 'all' })
  return {
    request: async (): Promise<string> => {
      const { data, errors } = await mutate()
      if (!data?.requestPasswordSetupLink) throw firstError(errors, 'No fue posible enviar el enlace.')
      return data.requestPasswordSetupLink.message
    },
    loading: state.loading
  }
}
