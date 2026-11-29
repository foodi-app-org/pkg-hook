
import {
  GET_CONFIGURATION,
  GET_RESOLVED_CONFIGURATION
} from '../graphql/queries'
import {
  type AppConfiguration,
  type ConfigurationIdentity,
  type ResolvedConfiguration,
  ConfigurationScope
} from '../types/configuration.types'

import type { ApolloCache } from '@apollo/client'

const PRIORITY: Record<ConfigurationScope, number> = {
  [ConfigurationScope.APP]: 1,
  [ConfigurationScope.STORE]: 2,
  [ConfigurationScope.USER]: 3
}

interface ExactConfigurationQuery {
  getConfiguration: AppConfiguration | null
}

interface ResolvedConfigurationQuery {
  getResolvedConfiguration: (
    ResolvedConfiguration & {
      __typename?: string
    }
  ) | null
}

interface ListArgs {
  scope?: ConfigurationScope
  componentName?: string
  search?: string
  offset?: number
}

const parseListArgs = (storeFieldName: string): ListArgs | null => {
  const start = storeFieldName.indexOf('(')
  if (start === -1) return {}
  try {
    return JSON.parse(storeFieldName.slice(start + 1, -1)) as ListArgs
  } catch {
    return null
  }
}

/**
 * Existing entities update through normalization, but a key saved for the
 * first time is missing from every cached `getConfigurations` list. Append it
 * to lists whose arguments match (same scope/component, first page, no search).
 * @param cache - Apollo cache.
 * @param configuration - Persisted server configuration.
 * @returns Nothing.
 */
const appendToConfigurationLists = (
  cache: ApolloCache<unknown>,
  configuration: AppConfiguration
): void => {
  const id = cache.identify({ ...configuration, __typename: 'AppConfiguration' })
  if (!id) return

  cache.modify({
    id: 'ROOT_QUERY',
    fields: {
      getConfigurations (existing: readonly unknown[] = [], { storeFieldName, readField, toReference }) {
        const args = parseListArgs(storeFieldName)
        if (!args || args.scope !== configuration.scope) return existing
        if (args.componentName && args.componentName !== configuration.componentName) return existing
        if (args.search || (args.offset ?? 0) > 0) return existing
        if (existing.some(ref => readField('id', ref as never) === configuration.id)) return existing
        const ref = toReference(id)
        return ref ? [...existing, ref] : existing
      }
    }
  })
}

/**
 * Updates the exact and resolved configuration caches.
 *
 * Rules:
 * - USER > STORE > APP.
 * - Older versions must not replace newer versions
 *   of the same scoped configuration.
 * - Resolved configuration must preserve its typename.
 * - Missing resolved queries remain uninitialized.
 *
 * @param cache Apollo Client cache.
 * @param configuration Persisted server configuration.
 */
export const writeConfigurationCache = (
  cache: ApolloCache<unknown>,
  configuration: AppConfiguration
): void => {
  if (!configuration) return

  const identity: ConfigurationIdentity = {
    scope: configuration.scope,
    componentName: configuration.componentName,
    key: configuration.key
  }

  const resolvedVariables = {
    componentName: configuration.componentName,
    key: configuration.key
  }

  // 1. Read the current exact configuration.
  const exact = cache.readQuery<ExactConfigurationQuery>({
    query: GET_CONFIGURATION,
    variables: identity
  })

  const currentExact = exact?.getConfiguration

  // Ignore an outdated version of the same entity.
  if (
    currentExact &&
    currentExact.id === configuration.id &&
    currentExact.version > configuration.version
  ) {
    return
  }

  // 2. Update the exact scoped configuration.
  cache.writeQuery({
    query: GET_CONFIGURATION,
    variables: identity,
    data: {
      getConfiguration: {
        ...configuration,
        __typename: 'AppConfiguration'
      }
    }
  })

  // 2b. Make newly created keys visible in matching list queries.
  appendToConfigurationLists(cache, configuration)

  // 3. Read the current resolved configuration.
  const resolved = cache.readQuery<ResolvedConfigurationQuery>({
    query: GET_RESOLVED_CONFIGURATION,
    variables: resolvedVariables
  })

  // Do not initialize a query whose precedence
  // has not been resolved by the server.
  if (!resolved) return

  const current = resolved.getResolvedConfiguration

  // A null result does not provide the resolved typename.
  // Invalidate it so the server resolves it again.
  if (!current) {
    cache.evict({
      id: 'ROOT_QUERY',
      fieldName: 'getResolvedConfiguration',
      args: resolvedVariables
    })

    return
  }

  const incomingPriority = PRIORITY[configuration.scope]
  const currentPriority = PRIORITY[current.sourceScope]

  // 4. Lower scopes cannot override higher scopes.
  if (incomingPriority < currentPriority) {
    return
  }

  // 5. Compare versions only within the same scope.
  if (
    configuration.scope === current.sourceScope &&
    configuration.version < current.version
  ) {
    return
  }

  // 6. Update the resolved configuration.
  cache.writeQuery({
    query: GET_RESOLVED_CONFIGURATION,
    variables: resolvedVariables,
    data: {
      getResolvedConfiguration: {
        ...current,
        componentName: configuration.componentName,
        key: configuration.key,
        value: configuration.value,
        sourceScope: configuration.scope,
        version: configuration.version,
        updatedAt: configuration.updatedAt
      }
    }
  })
}
