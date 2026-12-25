import { type RefObject, useEffect } from 'react'

/**
 * Publica en una variable CSS del elemento el alto realmente libre entre el borde superior del elemento y el borde
 * inferior de su contenedor con scroll (descuenta cabecera, migas y márgenes del layout, sea cual sea su alto).
 * @param ref - Elemento que debe caber.
 * @param cssVariable - Variable CSS que recibe el alto en px.
 * @param minHeight - Por debajo de este alto no se publica nada.
 */
export function useFitScrollParent(ref: RefObject<HTMLElement | null>, cssVariable = '--fit-height', minHeight = 240): void {
  useEffect(() => {
    const el = ref.current
    if (!el || typeof window === 'undefined') return undefined
    let parent: HTMLElement | null = el.parentElement
    while (parent && parent !== document.body) {
      const overflowY = window.getComputedStyle(parent).overflowY
      if (overflowY === 'auto' || overflowY === 'scroll') break
      parent = parent.parentElement
    }
    const bottomOf = () => (parent && parent !== document.body ? parent.getBoundingClientRect().bottom : window.innerHeight)
    const measure = () => {
      const free = Math.floor(bottomOf() - el.getBoundingClientRect().top)
      if (free > minHeight) el.style.setProperty(cssVariable, `${free}px`)
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    if (parent && parent !== document.body) observer?.observe(parent)
    observer?.observe(document.body)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [ref, cssVariable, minHeight])
}
