import { useEffect, useState } from 'react'

/**
 * Copy of a value that only changes after it stays still for `delay` ms. For searches: the input
 * answers at once and the query waits for a pause.
 * @param value - Live value.
 * @param delay - Quiet time in milliseconds.
 * @returns Last settled value.
 */
export const useDebouncedValue = <T>(value: T, delay = 300): T => {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => { setDebounced(value) }, delay)
    return () => { clearTimeout(timer) }
  }, [value, delay])
  return debounced
}
