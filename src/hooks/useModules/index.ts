import { gql, useQuery } from '@apollo/client'
import { useEffect, useMemo, useRef } from 'react'

import { validateModules } from './helpers/validateModules'

/**
 * GraphQL query to get modules and submodules
 */
const GET_MODULES = gql`
  query GetModules {
    modules {
      mName
      mId
      mPath
      mPriority
      mIcon
      view
      subModules {
        smId
        smName
        smPath
        view
        smIcon
        smState
      }
    }
  }
`

/**
 * SubModule entity
 */
export interface SubModule {
  smId: string
  smName: string
  smPath: string
  smIcon?: string | null
  smState?: number | boolean | null
  view?: string | null
}

/**
 * Module entity
 */
export interface Module {
  mId: string
  mName: string
  mPath: string
  mPriority?: number | null
  mIcon?: string | null
  view?: string | null
  subModules?: SubModule[]
}

/**
 * Permissions map
 */
export type Permissions = Record<string, string[] | boolean | Record<string, boolean> | null | undefined>

/**
 * User role structure
 */
export interface Role {
  permissions?: Permissions
}

/**
 * User data structure
 */
export interface UserData {
  role?: Role
}

/**
 * Hook params
 */
export interface UseModulesParams {
  dataUser?: UserData
  callback?: (modules: Module[]) => void
}

/**
 * Hook return type
 */
export interface UseModulesResult {
  loading: boolean
  error?: Error
  modules: Module[]
}

const isObject = (value: unknown): value is Record<string, any> =>
  value !== null && typeof value === 'object'

/**
 * Drops null / malformed entries the API may return (e.g. a module whose
 * submodules failed to resolve) and sorts by priority, so the menu always
 * renders whatever is valid instead of failing as a whole.
 * @param modules - Raw modules from the API.
 * @returns Clean modules with `subModules` always as an array.
 */
export const sanitizeModules = (modules: unknown): Module[] => {
  if (!Array.isArray(modules)) return []
  return modules
    .filter((module): module is Module => isObject(module) && typeof module.mId === 'string' && module.mId !== '')
    .map((module) => ({
      ...module,
      subModules: (Array.isArray(module.subModules) ? module.subModules : [])
        .filter((subModule): subModule is SubModule => isObject(subModule) && typeof subModule.smId === 'string' && subModule.smId !== '')
    }))
    .sort((a, b) => (a.mPriority ?? Number.MAX_SAFE_INTEGER) - (b.mPriority ?? Number.MAX_SAFE_INTEGER))
}

/**
 * Custom hook to fetch and validate modules based on user permissions.
 * Resilient: partial GraphQL errors keep the valid data, malformed entries are
 * dropped, and a failed refetch keeps the last good menu instead of emptying it.
 *
 * @param {UseModulesParams} params - Hook parameters
 * @returns {UseModulesResult}
 */
export const useModules = ({
  dataUser = {},
  callback = () => {}
}: UseModulesParams = {}): UseModulesResult => {
  const permissions: Permissions = dataUser?.role?.permissions ?? {}
  const lastGoodRef = useRef<Module[]>([])
  const callbackRef = useRef(callback)
  callbackRef.current = callback
  const lastNotifiedRef = useRef('')

  const { loading, error, data } = useQuery<{ modules: Module[] }>(GET_MODULES, {
    fetchPolicy: 'cache-and-network',
    // Keep partial data when some field (e.g. one module's subModules) fails.
    errorPolicy: 'all',
    onError: (err) => {
      console.error('Error fetching modules:', err)
    }
  })

  const modules = useMemo(() => {
    const clean = sanitizeModules(data?.modules)
    if (clean.length > 0) lastGoodRef.current = clean
    return clean.length > 0 ? clean : lastGoodRef.current
  }, [data?.modules])

  // Notify on any new list (network, cache or partial), not only on onCompleted,
  // which Apollo skips for cached and partially failed results.
  useEffect(() => {
    if (modules.length === 0) return
    const signature = JSON.stringify(modules)
    if (signature === lastNotifiedRef.current) return
    lastNotifiedRef.current = signature
    try {
      callbackRef.current(modules)
    } catch (err) {
      console.error('useModules callback failed:', err)
    }
  }, [modules])

  const filteredModules: Module[] = useMemo(
    () => validateModules(modules, permissions) as Module[],
    [modules, permissions]
  )

  return {
    loading,
    error: error ?? undefined,
    modules: filteredModules
  }
}
