import { useQuery, type WatchQueryFetchPolicy } from '@apollo/client'

import {
  GET_CONFIGURATIONS
} from './graphql/queries'
import {
  ConfigurationScope
} from './types/configuration.types'

interface Params {
  scope: ConfigurationScope
  componentName?: string
  search?: string
  limit?: number
  offset?: number
  skip?: boolean
  /**
   * The cache key is not per user/store. Personal screens should pass
   * 'cache-and-network' so a stale entry is always revalidated.
   */
  fetchPolicy?: WatchQueryFetchPolicy
}

export const useGetConfigurations = ({
  scope,
  componentName,
  search,
  limit = 100,
  offset = 0,
  skip = false,
  fetchPolicy = 'cache-first'
}: Params) => {
  const {
    data,
    loading,
    error,
    refetch,
    fetchMore
  } = useQuery(GET_CONFIGURATIONS, {
    variables: {
      scope,
      componentName,
      search,
      limit,
      offset
    },
    skip,
    fetchPolicy,
    nextFetchPolicy: 'cache-first'
  })

  return {
    configurations: data?.getConfigurations ?? [],
    loading,
    error,
    refetch,
    fetchMore
  }
}