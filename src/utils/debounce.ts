/**
 * Delays a function until `wait` ms pass without new calls, and then runs it once with the
 * arguments of the last call.
 * @param callback - Function.
 * @param wait - Quiet time in milliseconds.
 * @returns Delayed function.
 */
export const debounce = <Args extends unknown[]>(callback: (...args: Args) => void, wait: number): ((...args: Args) => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  return (...args) => {
    clearTimeout(timer)
    timer = setTimeout(() => { callback(...args) }, wait)
  }
}
