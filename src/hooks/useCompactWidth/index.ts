'use client'

import {
 type RefObject, useLayoutEffect, useRef, useState 
} from 'react'

/** Default limit of the phone composition; it matches the container queries of the lists. */
export const COMPACT_WIDTH = 640

/**
 * `true` when the measured width belongs to the phone composition (0 = not laid out yet).
 * @param width - Measured width; 0 = not laid out yet.
 * @param limit - Widest compact width.
 * @returns Whether it is compact.
 */
export const isCompactWidth = (width: number, limit: number = COMPACT_WIDTH): boolean => width > 0 && width <= limit

/**
 * Tells whether the observed element is narrow enough for the phone composition. It follows the
 * element (not the viewport), so it agrees with the CSS container queries of the same block.
 * Not measured (server, tests without layout) = not compact: the desktop composition is the default.
 * @param limit - Widest compact width.
 * @returns Ref for the element and whether it is compact.
 */
export function useCompactWidth<T extends HTMLElement> (limit: number = COMPACT_WIDTH): [RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null)
  const [compact, setCompact] = useState(false)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) { return undefined }
    const measure = (): void => setCompact(isCompactWidth(element.getBoundingClientRect().width, limit))
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [limit])

  return [ref, compact]
}

export interface ScrollEdges { start: boolean, end: boolean }

/**
 * Which sides of a horizontal scroller still hide content (1 px tolerance for fractional widths).
 * @param scrollLeft - Current offset.
 * @param clientWidth - Visible width.
 * @param scrollWidth - Content width.
 * @returns Sides with hidden content.
 */
export const scrollEdgesOf = (scrollLeft: number, clientWidth: number, scrollWidth: number): ScrollEdges => ({
  start: scrollLeft > 1,
  end: scrollLeft + clientWidth < scrollWidth - 1
})

/**
 * Tracks the hidden sides of a horizontal scroller, to show where there is more to see.
 * @returns Ref for the scroller and its hidden sides.
 */
export function useScrollEdges<T extends HTMLElement> (): [RefObject<T | null>, ScrollEdges] {
  const ref = useRef<T | null>(null)
  const [edges, setEdges] = useState<ScrollEdges>({ start: false, end: false })

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) { return undefined }
    const measure = (): void => {
      const next = scrollEdgesOf(element.scrollLeft, element.clientWidth, element.scrollWidth)
      setEdges(previous => previous.start === next.start && previous.end === next.end ? previous : next)
    }
    measure()
    element.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(element)
    // Chips added or renamed change the scrollable width without resizing the scroller.
    const mutations = typeof MutationObserver === 'undefined' ? null : new MutationObserver(measure)
    mutations?.observe(element, { childList: true, subtree: true, characterData: true })
    return () => {
      element.removeEventListener('scroll', measure)
      observer?.disconnect()
      mutations?.disconnect()
    }
  }, [])

  return [ref, edges]
}
