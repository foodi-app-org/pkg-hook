import { useEffect } from 'react'

type ConnectionListener = (online: boolean) => void

/**
 * Subscribes `onChange` to the `online`/`offline` events of `target` and returns the unsubscribe function.
 * The same handler reference is added and removed, so unsubscribing leaves no listener behind.
 * @param target event target that emits `online`/`offline` (the window in the browser)
 * @param readOnline reads the current connectivity when an event fires
 * @param onChange receives the connectivity read after each event
 * @returns function that removes both listeners
 */
export const subscribeConnectionStatus = (
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  readOnline: () => boolean,
  onChange: ConnectionListener
): (() => void) => {
  const handler = () => { onChange(readOnline()) }
  target.addEventListener('online', handler)
  target.addEventListener('offline', handler)
  return () => {
    target.removeEventListener('online', handler)
    target.removeEventListener('offline', handler)
  }
}

/**
 * Reports connectivity changes. The listeners are registered once per mount and removed on unmount: registering
 * them in the hook body added a new pair on every render of the caller, each one retaining that render's fiber tree.
 * @param root0 hook options
 * @param root0.setConnectionStatus receives `navigator.onLine` after each connectivity event
 */
export const useConnection = ({ setConnectionStatus }: { setConnectionStatus: ConnectionListener }) => {
  useEffect(() => {
    if (globalThis.window === undefined) return undefined
    return subscribeConnectionStatus(globalThis.window, () => navigator.onLine, setConnectionStatus)
  }, [setConnectionStatus])
}
