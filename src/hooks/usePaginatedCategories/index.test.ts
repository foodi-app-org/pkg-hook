/** @jest-environment jsdom */
import { MockedProvider } from '@apollo/client/testing'
import { act, renderHook, waitFor } from '@testing-library/react'
import React from 'react'

import { GET_PAGINATED_CATEGORY_PRODUCTS } from './queries'

import { usePaginatedCategories } from './index'


const row = (values: Record<string, unknown>) => ({
  __typename: 'catProducts', idStore: null, ProDescription: null, ProImage: null, pState: 1, productCount: 0, createdAt: null, updatedAt: null, ...values
})

describe('usePaginatedCategories', () => {
  const mock = {
    request: {
      query: GET_PAGINATED_CATEGORY_PRODUCTS,
      variables: { page: 1, max: 20, search: undefined, pState: 0, mode: 'offset' }
    },
    result: {
      data: {
        catProductsPaginated: {
          __typename: 'CategoryProductsPaginatedResult',
          success: true,
          message: 'OK',
          data: [row({ carProId: 'one', pName: 'Bebidas', pState: 0, productCount: 3 })],
          pagination: { __typename: 'CategoryPaginationMeta', totalRecords: 1, totalPages: 1, currentPage: 1, pageSize: 20, mode: 'offset' },
          nextCursor: null,
          stateCounts: { __typename: 'CategoryStateCounts', total: 4, active: 3, inactive: 1, archived: 2 }
        }
      }
    }
  }
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    React.createElement(MockedProvider, { mocks: [mock], addTypename: true }, children)
  )

  it('loads inactive categories when pState=0', async () => {
    const { result } = renderHook(() => usePaginatedCategories({ pState: 0 }), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.categories[0]?.pName).toBe('Bebidas')
    expect(result.current.pagination.totalRecords).toBe(1)
  })

  it('clamps the page size and exposes actions', () => {
    const { result } = renderHook(() => usePaginatedCategories({ enabled: false, pageSize: 1000 }), { wrapper })
    expect(result.current.pageSize).toBe(100)
    act(() => result.current.goToPage(2))
    expect(result.current.page).toBe(2)
    act(() => result.current.previousPage())
    expect(result.current.page).toBe(1)
  })

  it('manda el orden al servidor, vuelve a la página 1 y conserva lo anterior mientras responde', async () => {
    const sort = [{ field: 'NAME' as const, direction: 'ASC' as const }]
    const page = (pName: string, variables: Record<string, unknown>) => ({
      request: { query: GET_PAGINATED_CATEGORY_PRODUCTS, variables: { max: 20, search: undefined, pState: undefined, mode: 'offset', ...variables } },
      result: { data: { catProductsPaginated: { ...mock.result.data.catProductsPaginated, data: [row({ carProId: pName, pName })], pagination: { ...mock.result.data.catProductsPaginated.pagination, totalRecords: 40, totalPages: 2 } } } }
    })
    const sorted = ({ children }: { children: React.ReactNode }) => (
      React.createElement(MockedProvider, { mocks: [page('Uno', { page: 1 }), page('Dos', { page: 2 }), page('Árabe', { page: 1, sort })] }, children)
    )
    const { result, rerender } = renderHook((props: { sort?: typeof sort }) => usePaginatedCategories(props), { wrapper: sorted, initialProps: {} })
    await waitFor(() => expect(result.current.categories[0]?.pName).toBe('Uno'))
    act(() => result.current.goToPage(2))
    expect(result.current.previous?.data[0]?.pName).toBe('Uno')
    expect(result.current.stateCounts?.archived).toBe(2)
    await waitFor(() => expect(result.current.categories[0]?.pName).toBe('Dos'))
    act(() => { rerender({ sort }); result.current.goToPage(1) })
    await waitFor(() => expect(result.current.categories[0]?.pName).toBe('Árabe'))
    expect(result.current.page).toBe(1)
  })

  it('al actualizar una pestaña vacía no ofrece las filas de la anterior', async () => {
    const answer = (pState: number, data: unknown[]) => ({
      request: { query: GET_PAGINATED_CATEGORY_PRODUCTS, variables: { ...mock.request.variables, pState } },
      result: { data: { catProductsPaginated: { ...mock.result.data.catProductsPaginated, data } } }
    })
    const tabs = ({ children }: { children: React.ReactNode }) => (
      React.createElement(MockedProvider, { mocks: [answer(1, [row({ carProId: 'one', pName: 'Bebidas' })]), answer(-1, []), answer(-1, [])] }, children)
    )
    const seen: Array<{ loading: boolean, previous: unknown }> = []
    const { result, rerender } = renderHook((props: { pState: number }) => {
      const value = usePaginatedCategories(props)
      seen.push({ loading: value.loading, previous: value.previous })
      return value
    }, { wrapper: tabs, initialProps: { pState: 1 } })
    await waitFor(() => expect(result.current.categories).toHaveLength(1))
    rerender({ pState: -1 })
    expect(result.current.previous?.data).toHaveLength(1)
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.previous).toBeNull()
    seen.length = 0
    await act(async () => { await result.current.refetch() })
    expect(seen.some(item => item.loading)).toBe(true)
    expect(seen.every(item => item.previous === null)).toBe(true)
    expect(result.current.categories).toEqual([])
  })
})
