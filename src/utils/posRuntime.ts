/** Runtime config published by the desktop app (`window.__POS_RUNTIME__`). */
export type PosRuntime = { backendUrl?: string | null, lanEnabled?: boolean | null }

/**
 * Current runtime config, if any.
 * @returns {PosRuntime | undefined} Config published by the page (undefined on the server or without it).
 */
export const posRuntime = (): PosRuntime | undefined => typeof window === 'undefined'
  ? undefined
  : (window as Window & { __POS_RUNTIME__?: PosRuntime }).__POS_RUNTIME__

/**
 * Backend base URL (no trailing slash). The desktop app (it always publishes
 * `lanEnabled`) never falls back to the build-time URL, whose fixed port may
 * belong to another program: '' means "backend unavailable". Web/dev keep
 * the build-time fallback.
 * @param {string | null | undefined} fallback - Build-time URL (web/dev).
 * @param {PosRuntime | undefined} runtime - Runtime config (defaults to the page's).
 * @returns {string} Backend base URL or ''.
 */
export const runtimeBackendBase = (fallback?: string | null, runtime: PosRuntime | undefined = posRuntime()): string => {
  const desktop = runtime?.lanEnabled !== undefined && runtime?.lanEnabled !== null
  const raw = desktop ? runtime?.backendUrl : (runtime?.backendUrl || fallback)
  return String(raw ?? '').trim().replace(/\/+$/, '')
}
