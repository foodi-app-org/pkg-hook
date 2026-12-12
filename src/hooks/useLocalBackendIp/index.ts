import { useQuery, gql } from '@apollo/client'

import { type PosRuntime, posRuntime, runtimeBackendBase } from '../../utils/posRuntime'

/**
 * GraphQL query to get the local IP of the backend server.
 */
const GET_LOCAL_BACKEND_IP = gql`
  query GetLocalBackendIp {
    getLocalBackendIp
  }
`


/**
 * Effective backend port: runtime value published by the desktop app
 * (OS-assigned) first, then the build-time URL.
 * @param {PosRuntime} [runtime] - Desktop runtime config (window.__POS_RUNTIME__).
 * @returns {string | undefined} Backend port.
 */
const backendPort = (runtime?: PosRuntime): string | undefined => {
  const raw = runtimeBackendBase(process.env.NEXT_PUBLIC_URL_BACK_SERVER || process.env.URL_ADMIN_SERVER, runtime)
  if (!raw) return undefined
  try {
    const url = new URL(raw)
    return url.port || (url.protocol === 'https:' ? '443' : '80')
  } catch {
    return undefined
  }
}

/**
 * LAN URL of the backend for other devices. null (and lanDisabled) when the
 * desktop app runs with LAN access disabled: the backend is bound to
 * loopback, so the URL would be refused. Without a desktop runtime
 * (web/dev) lanEnabled is absent and the URL is built as before.
 * @param {string | null | undefined} ip - LAN IPv4 reported by the backend.
 * @param {PosRuntime} [runtime] - Desktop runtime config (window.__POS_RUNTIME__).
 * @returns {{ urlBackend: string | null, lanDisabled: boolean }} LAN URL and flag.
 */
export const lanBackendUrl = (ip: string | null | undefined, runtime?: PosRuntime): { urlBackend: string | null, lanDisabled: boolean } => {
  const lanDisabled = runtime?.lanEnabled === false
  const port = backendPort(runtime)
  return {
    urlBackend: !lanDisabled && ip && port ? `http://${ip}:${port}` : null,
    lanDisabled
  }
}

/**
 * Custom hook to fetch the local IP address of the backend server.
 *
 * When the desktop app runs with LAN access disabled (backend bound to
 * loopback) the LAN URL would be refused: `urlBackend` is null and
 * `lanDisabled` is true. Web/dev (no desktop runtime) keep the LAN URL.
 *
 * @returns {Object} - Contains the IP string, loading state, error and lanDisabled.
 */
export const useLocalBackendIp = () => {
  const {
    data,
    loading,
    error
  } = useQuery(GET_LOCAL_BACKEND_IP)
  const { urlBackend: buildUrlBackend, lanDisabled } = lanBackendUrl(data?.getLocalBackendIp, posRuntime())

  return {
    urlBackend: buildUrlBackend,
    ip: data?.getLocalBackendIp || null,
    loading,
    error,
    lanDisabled
  }
}
