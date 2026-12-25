/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react'

import { useLastShown } from '../useLastShown'
import { useReportDirty } from '../useReportDirty'

import { useKeptAnswer } from './index'

describe('estado conservado entre renders', () => {
  it('useKeptAnswer conserva la respuesta de la misma clave y nunca la de otra', () => {
    const { result, rerender } = renderHook(
      ({ value, key, failed }: { value: string | undefined, key: string, failed: boolean }) => useKeptAnswer(value, key, failed),
      { initialProps: { value: 'turno', key: 'caja-1', failed: false } as { value: string | undefined, key: string, failed: boolean } }
    )
    rerender({ value: undefined, key: 'caja-1', failed: true })
    expect(result.current).toBe('turno')
    rerender({ value: undefined, key: 'caja-2', failed: true })
    expect(result.current).toBeUndefined()
  })

  it('useLastShown mantiene el contenido al cerrar', () => {
    const { result, rerender } = renderHook(({ value }: { value: string | null }) => useLastShown(value), { initialProps: { value: 'p1' } as { value: string | null } })
    rerender({ value: null })
    expect(result.current).toBe('p1')
    rerender({ value: 'p2' })
    expect(result.current).toBe('p2')
  })

  it('useReportDirty avisa los cambios y limpia al desmontar', () => {
    const onDirty = jest.fn()
    const { rerender, unmount } = renderHook(({ dirty }) => { useReportDirty(dirty, onDirty) }, { initialProps: { dirty: false } })
    rerender({ dirty: true })
    expect(onDirty).toHaveBeenLastCalledWith(true)
    unmount()
    expect(onDirty).toHaveBeenLastCalledWith(false)
  })
})
