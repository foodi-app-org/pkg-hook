import {
  NetworkStatus,
  useQuery
} from '@apollo/client'

import { getRoleErrorMessage } from './notification.helpers'
import { GET_ALL_ROLES } from './queries'

import type {
  GetRolesResponse,
  GetRolesVars,
  UseGetRolesParams,
  UseGetRolesReturn
} from './types'


export const useGetRoles = ({
  idStore,
  max = 25,
  page = 1,
  search,
  fromDate,
  toDate,
  includeInactive = false,
  skip = false,
  sendNotification
}: UseGetRolesParams = {}): UseGetRolesReturn => {
  const {
    loading,
    error,
    data,
    refetch,
    networkStatus
  } = useQuery<
    GetRolesResponse,
    GetRolesVars
  >(GET_ALL_ROLES, {
    skip,

    variables: {
      idStore,
      max,
      page,
      search: search?.trim() || undefined,
      fromDate,
      toDate,
      includeInactive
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

  const response = data?.getRoles ?? undefined

  const roles = response?.data ?? []

  const pagination = response?.pagination ?? null

  const initialLoading = loading && !response

  const refreshing =
    networkStatus === NetworkStatus.refetch

  return [
    response,
    {
      loading: initialLoading,
      buttonLoading: loading,
      refreshing,
      error,
      refetch,

      roles,
      pagination,

      totalRecords: pagination?.totalRecords ?? roles.length,
      totalPages: pagination?.totalPages ?? 0,
      currentPage: pagination?.currentPage ?? page
    }
  ]
}
