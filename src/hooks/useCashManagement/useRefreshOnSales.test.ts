/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react'

import { useRefreshOnSales } from './useRefreshOnSales'

let mockEmit: (event: { topics: string[] }) => void = () => undefined
const mockSubscribed = jest.fn()
jest.mock('./useCashRealtime', () => ({
  useCashRealtime: (storeId: string, enabled: boolean, onSignal: (event: { topics: string[] }) => void) => {
    mockSubscribed(storeId, enabled)
    mockEmit = onSignal
  }
}))

describe('useRefreshOnSales', () => {
  beforeEach(() => { jest.useFakeTimers(); mockSubscribed.mockClear() })
  afterEach(() => { jest.useRealTimers() })

  it('una ráfaga de ventas refresca una sola vez; otros temas no', () => {
    const refresh = jest.fn()
    renderHook(() => { useRefreshOnSales('store-1', true, refresh, 500) })
    expect(mockSubscribed).toHaveBeenLastCalledWith('store-1', true)
    mockEmit({ topics: ['SESSION'] })
    mockEmit({ topics: ['SALES'] })
    jest.advanceTimersByTime(300)
    mockEmit({ topics: ['SALES', 'PAYMENTS'] })
    jest.advanceTimersByTime(499)
    expect(refresh).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('sin comercio no se suscribe', () => {
    renderHook(() => { useRefreshOnSales(null, true, jest.fn()) })
    expect(mockSubscribed).toHaveBeenLastCalledWith('', false)
  })
})
