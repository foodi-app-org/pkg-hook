import { useApolloClient } from '@apollo/client'
import { useState } from 'react'


import { Cookies } from '../../cookies/index'
import { getCurrentDomain } from '../../utils'
import { cookieSecure, runtimeBackendBase } from '../../utils/posRuntime'
import { clearRecentOrdersStorage } from '../useManageNewOrder'
import { clearPendingOrdersStorage } from '../useSales/helpers/pending-orders.storage'

import { signOutAuth } from './helpers'

import type { SetAlertBoxFn } from 'typesdefs'

/**
 * Options for the hook.
 */
export interface UseLogoutOptions {
  setAlertBox?: SetAlertBoxFn
}

export type LogoutParams = {
  redirect?: boolean
  refresh?: boolean
}

export type UseLogoutReturn = {
  onClickLogout: (params?: LogoutParams) => Promise<void>
  loading: boolean
  error: boolean
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Same rule as the admin login/refresh: on the LAN a `localhost` backend URL
 * follows the page host. Otherwise logout hit another host, the HttpOnly
 * refresh cookie was not sent and its family was never revoked.
 * @param {string | null | undefined} raw - Configured backend URL.
 * @returns {string} Backend URL reachable from this page.
 */
const resolveBackendUrl = (raw?: string | null): string => {
  const value = String(raw ?? '').trim().replace(/\/+$/, '')
  if (!value || typeof window === 'undefined') return value
  try {
    const url = new URL(value)
    if (LOCAL_HOSTS.has(url.hostname) && !LOCAL_HOSTS.has(window.location.hostname)) {
      url.hostname = window.location.hostname
      return url.toString().replace(/\/+$/, '')
    }
  } catch {
    return value
  }
  return value
}

/**
 * useLogout hook
 *
 * @param {UseLogoutOptions} options - Optional callbacks and behavior overrides.
 * @returns {UseLogoutReturn} - logout function and state.
 */
export const useLogout = ({
  setAlertBox = ({ message }: { message: string }) => ({ message })
}: UseLogoutOptions = {}): UseLogoutReturn => {
  const [loading, setLoading] = useState<boolean>(false)
  const [error, setError] = useState<boolean>(false)
  const client = useApolloClient()

  /**
   * Remove a single cookie taking domain into account.
   * @param {string} cookieName
   */
  const eliminarCookie = async (cookieName: string): Promise<void> => {
    try {
      let domain = getCurrentDomain() as string | undefined

      // If running on localhost, allow undefined domain for the cookie library.
      if (domain === 'localhost') domain = undefined

      const formattedDomain: string | undefined =
        typeof domain === 'string' ? domain : undefined

      Cookies.remove(cookieName, {
        domain: formattedDomain,
        path: '/',
        // Con `Secure` en http el navegador ignora el borrado y la cookie sobrevive al cierre de sesión.
        secure: cookieSecure()
      })
      // Host-only copy (older builds wrote the access token without domain):
      // without this the token survived logout.
      if (formattedDomain) Cookies.remove(cookieName, { path: '/' })
      // keep console logs for debugging in dev only
      if (process.env.NODE_ENV !== 'production') {
        // eslint-disable-next-line no-console
        console.log(`Cookie "${cookieName}" removed.`)
      }
    } catch (err) {

      console.error('Error removing cookie:', err)
      throw new Error('Error removing cookie.')
    }
  }

  /**
   * Revokes the server-side refresh-token family and clears the HttpOnly
   * refresh cookie by calling the backend logout endpoint. Best-effort: a
   * network/HTTP failure must never block client-side logout.
   */
  const revokeServerSession = async (): Promise<void> => {
    try {
      // Runtime endpoint published by the desktop app (OS-assigned port) wins;
      // on the desktop there is no build-time fallback ('' → skip the request).
      const backendUrl = resolveBackendUrl(runtimeBackendBase(process.env.NEXT_PUBLIC_URL_BACK_SERVER))
      if (!backendUrl) { return }
      await fetch(`${backendUrl}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' }
      })
    } catch {
      // ignore: logout must proceed regardless of server reachability
    }
  }

  const clearApolloCache = async (): Promise<void> => {
    try {
      await client?.clearStore()
    } catch (err) {
      if (process.env.NODE_ENV !== 'production') {
        console.error('Error clearing Apollo cache:', err)
      }
    }
  }

  /**
   * Remove all known session cookies. Throws if any removal fails.
   */
  const deleteCookie = async (): Promise<void> => {
    // Revoke the refresh-token family server-side first (best-effort).
    await revokeServerSession()
    await eliminarCookie(String(process.env.NEXT_PUBLIC_SESSION_NAME))
    await eliminarCookie(String(process.env.NEXT_LOCAL_SALES_STORE))
    await eliminarCookie('restaurant')
    await eliminarCookie('usuario')
    await eliminarCookie('session')
    // Las órdenes en espera (pos_pending_orders) viven en cookie y no deben
    // sobrevivir a la sesión del operador: se eliminan en cada cierre de sesión.
    clearPendingOrdersStorage()
    clearRecentOrdersStorage()
    // Cached queries (configurations, access, orders…) belong to this user:
    // drop them in every logout path, not only the redirecting one.
    await clearApolloCache()
  }

  /**
   * Logout flow.
   * - supports `redirect` (default true)
   * - supports `refresh` when redirect is false (will delete cookies and reload the page)
   *
   * @param {LogoutParams} params
   */
  const onClickLogout = async (params?: LogoutParams): Promise<void> => {
    const redirect = params?.redirect ?? true
    const refresh = params?.refresh ?? false

    try {
      if (redirect) {
        setLoading(true)
      }

      // If no redirect requested but a refresh was requested, clear cookies and reload.
      if (!redirect && refresh) {
        await deleteCookie()
        globalThis.location.reload()
        return
      }

      // If no redirect and no refresh: just clear cookies and exit.
      if (!redirect && !refresh) {
        await deleteCookie()
        return
      }

      // Proceed with server-side signout and cookie cleanup
      await deleteCookie()

      const port = globalThis.location.port ? `:${globalThis.location.port}` : ''
      const baseUrl = `${globalThis.location.protocol}//${globalThis.location.hostname}${port}`

      const logoutResponse = await fetch(`${baseUrl}/api/auth/signout/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include'
      })

      if (!logoutResponse.ok) {
        setLoading(false)
        setAlertBox({ message: 'Error signing out on server' })
        return
      }

      // consume response body (not used, but keep parity with previous behavior)
      try {
        await logoutResponse.json()
      } catch {
        // ignore invalid/no-json responses
      }

      // extra cookie removals (defensive)
      await eliminarCookie(String(process.env.NEXT_PUBLIC_SESSION_NAME))
      Cookies.remove(String(process.env.NEXT_LOCAL_SALES_STORE))
      Cookies.remove('restaurant')
      Cookies.remove('usuario')
      Cookies.remove('session')
      clearPendingOrdersStorage()
      clearRecentOrdersStorage()

      await clearApolloCache()

      setLoading(false)
      // Trigger third-party/sign-out helper (e.g., next-auth). We await to catch errors.
      try {
        await signOutAuth({ redirect: true, callbackUrl: '/' })
      } catch (err) {
        setError(true)

        console.error('Error in signOutAuth:', err)
        setAlertBox({ message: 'Ocurrió un error al cerrar sesión' })
      }
    } catch (err) {
      setLoading(false)
      setError(true)

      console.error('Logout error:', err)
      setAlertBox({ message: 'Ocurrió un error al cerrar sesión' })
    }
  }

  return {
    onClickLogout,
    loading,
    error
  }
}
