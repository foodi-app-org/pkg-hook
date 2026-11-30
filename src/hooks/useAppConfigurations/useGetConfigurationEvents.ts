import { useQuery, type WatchQueryFetchPolicy } from '@apollo/client'

import {
  GET_CONFIGURATION_EVENTS
} from './graphql/queries'
import {
  ConfigurationEvent,
  ConfigurationScope
} from './types/configuration.types'

interface Params {
  scope: ConfigurationScope
  /** Omit to list every component of the scope. */
  componentName?: string
  /** Omit to list every key of the component. */
  key?: string
  limit?: number
  offset?: number
  skip?: boolean
  fetchPolicy?: WatchQueryFetchPolicy
}

export const useGetConfigurationEvents = ({
  scope,
  componentName,
  key,
  limit = 50,
  offset = 0,
  skip = false,
  fetchPolicy = 'cache-first'
}: Params) => {
  const {
    data,
    loading,
    error,
    refetch
  } = useQuery(
    GET_CONFIGURATION_EVENTS,
    {
      variables: {
        scope,
        componentName,
        key,
        limit,
        offset
      },
      skip,
      fetchPolicy,
      nextFetchPolicy: 'cache-first'
    }
  )

  return {
    events: (data?.getConfigurationEvents ?? []) as ConfigurationEvent[],
    loading,
    error,
    refetch
  }
}
