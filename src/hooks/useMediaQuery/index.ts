import { useCallback, useSyncExternalStore } from 'react'

/**
 * Follows a CSS media query. On the server, during hydration and without `matchMedia` it is `false`.
 * @param query - Media query, e.g. `(max-width: 640px)`.
 * @returns Whether it matches now.
 */
export const useMediaQuery = (query: string): boolean => {
  const subscribe = useCallback((notify: () => void) => {
    const media = window.matchMedia?.(query)
    media?.addEventListener('change', notify)
    return () => { media?.removeEventListener('change', notify) }
  }, [query])
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(query)?.matches ?? false, () => false)
}
