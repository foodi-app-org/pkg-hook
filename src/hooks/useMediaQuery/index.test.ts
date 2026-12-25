/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react'

import { useMediaQuery } from './index'

describe('useMediaQuery', () => {
  it('sigue la consulta y se da de baja al desmontar', () => {
    let matches = false
    let notify: () => void = () => undefined
    const removeEventListener = jest.fn()
    window.matchMedia = jest.fn(() => ({
      get matches () { return matches },
      addEventListener: (_: string, listener: () => void) => { notify = listener },
      removeEventListener
    })) as unknown as typeof window.matchMedia
    const { result, unmount } = renderHook(() => useMediaQuery('(max-width: 640px)'))
    expect(result.current).toBe(false)
    act(() => { matches = true; notify() })
    expect(result.current).toBe(true)
    unmount()
    expect(removeEventListener).toHaveBeenCalledTimes(1)
  })

  it('sin matchMedia es false', () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia
    expect(renderHook(() => useMediaQuery('(max-width: 640px)')).result.current).toBe(false)
  })
})
