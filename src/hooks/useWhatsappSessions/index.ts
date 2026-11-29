import { gql, useMutation, useQuery } from '@apollo/client'

export type WhatsappSessionScope = 'USER' | 'STORE'

export interface WhatsappSender {
  id: string
  scope: WhatsappSessionScope
  label: string
  phone: string | null
  status: string
  ready: boolean
  qr: string | null
  canManage: boolean
  lastStatusAt: string | null
}

const SENDER_FIELDS = 'id scope label phone status ready qr canManage lastStatusAt'

export const GET_WHATSAPP_SENDERS = gql`
  query whatsappSenders { whatsappSenders { ${SENDER_FIELDS} } }
`

export const GET_WHATSAPP_SESSION = gql`
  query whatsappSession($id: ID!) { whatsappSession(id: $id) { ${SENDER_FIELDS} } }
`

export const LINK_WHATSAPP_SESSION = gql`
  mutation linkWhatsappSession($scope: WhatsappSessionScope!) { linkWhatsappSession(scope: $scope) { ${SENDER_FIELDS} } }
`

export const DISCONNECT_WHATSAPP_SESSION = gql`
  mutation disconnectWhatsappSession($id: ID!) { disconnectWhatsappSession(id: $id) { ${SENDER_FIELDS} } }
`

export const RECONNECT_WHATSAPP_SESSION = gql`
  mutation reconnectWhatsappSession($id: ID!) { reconnectWhatsappSession(id: $id) { ${SENDER_FIELDS} } }
`

/**
 * WhatsApp senders available to the user in the active store
 * ("Mi WhatsApp" and, with permission, "WhatsApp del comercio").
 * `pollIntervalMs` keeps the status/QR fresh while linking.
 */
export const useWhatsappSenders = ({ skip = false, pollIntervalMs = 0 }: { skip?: boolean, pollIntervalMs?: number } = {}) => {
  const { data, loading, error, refetch } = useQuery<{ whatsappSenders: WhatsappSender[] }>(GET_WHATSAPP_SENDERS, {
    skip,
    pollInterval: pollIntervalMs,
    fetchPolicy: 'network-only',
    notifyOnNetworkStatusChange: false
  })

  const senders = data?.whatsappSenders ?? []

  return {
    senders,
    mine: senders.find(sender => sender.scope === 'USER') ?? null,
    store: senders.find(sender => sender.scope === 'STORE') ?? null,
    loading,
    error,
    refetch
  }
}

export const useWhatsappSessionActions = () => {
  const options = { refetchQueries: ['whatsappSenders'], errorPolicy: 'none' as const }
  const [linkMutation, linkState] = useMutation(LINK_WHATSAPP_SESSION, options)
  const [disconnectMutation, disconnectState] = useMutation(DISCONNECT_WHATSAPP_SESSION, options)
  const [reconnectMutation, reconnectState] = useMutation(RECONNECT_WHATSAPP_SESSION, options)

  return {
    link: async (scope: WhatsappSessionScope): Promise<WhatsappSender> =>
      (await linkMutation({ variables: { scope } })).data.linkWhatsappSession,
    disconnect: async (id: string): Promise<WhatsappSender> =>
      (await disconnectMutation({ variables: { id } })).data.disconnectWhatsappSession,
    reconnect: async (id: string): Promise<WhatsappSender> =>
      (await reconnectMutation({ variables: { id } })).data.reconnectWhatsappSession,
    loading: linkState.loading || disconnectState.loading || reconnectState.loading
  }
}
