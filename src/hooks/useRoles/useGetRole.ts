import {
  NetworkStatus,
  useQuery
} from '@apollo/client'

import { getRoleErrorMessage } from './notification.helpers'
import { GET_ROLE } from './queries'

import type {
  GetRoleResponse,
  GetRoleVars,
  UseGetRoleParams
} from './types'



export const useGetRole = ({
  idRole,
  name,
  skip = false,
  sendNotification
}: UseGetRoleParams = {}) => {
  const normalizedId = idRole?.trim()
  const normalizedName = name?.trim()

  const invalidArguments =
    Boolean(normalizedId) === Boolean(normalizedName)

  const {
    data,
    loading,
    error,
    refetch,
    networkStatus
  } = useQuery<
    GetRoleResponse,
    GetRoleVars
  >(GET_ROLE, {
    skip: skip || invalidArguments,

    variables: {
      idRole: normalizedId || undefined,
      name: normalizedName || undefined
    },

    fetchPolicy: 'no-cache',
    notifyOnNetworkStatusChange: true,
    errorPolicy: 'none',

    onError: error => {
      sendNotification?.({
        title: 'Error',
        description: getRoleErrorMessage(error),
        backgroundColor: 'error'
      })
    }
  })

  return [
    data?.getRole ?? null,
    {
      loading,
      error,
      refetch,
      invalidArguments,
      refreshing:
        networkStatus === NetworkStatus.refetch
    }
  ] as const
}
