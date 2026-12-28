/** @jest-environment jsdom */
import { useQuery } from '@apollo/client'
import { renderHook } from '@testing-library/react'

import { invalidateProductCache, useDisableProduct, useInactiveInventory } from './index'

const mockMutate = jest.fn()
const mockClient = { cache: { batch: jest.fn(), gc: jest.fn() }, refetchQueries: jest.fn().mockResolvedValue([]) }
jest.mock('@apollo/client', () => ({
  gql: () => ({}),
  useApolloClient: () => mockClient,
  useMutation: () => [mockMutate, { loading: false }],
  useQuery: jest.fn()
}))

describe('useDisableProduct', () => {
  beforeEach(() => { jest.clearAllMocks() })

  it('un rechazo de refetchQueries no rompe disable ni lo marca como fallido', async () => {
    mockClient.refetchQueries.mockRejectedValueOnce(new Error('red'))
    mockMutate.mockResolvedValueOnce({ data: { disableProductWithInventory: { success: true, message: 'ok' } } })
    const { result } = renderHook(() => useDisableProduct())
    await expect(result.current.disable({ pId: 'p', inventory: 'KEEP' })).resolves.toMatchObject({ success: true })
    expect(mockClient.refetchQueries).toHaveBeenCalledTimes(1)
  })

  it('invalida la caché solo si la mutación tuvo éxito', async () => {
    const { result } = renderHook(() => useDisableProduct())
    mockMutate.mockResolvedValueOnce({ data: { disableProductWithInventory: { success: false, message: 'x' } } })
    await result.current.disable({ pId: 'p', inventory: 'KEEP' })
    expect(mockClient.cache.gc).not.toHaveBeenCalled()
    mockMutate.mockResolvedValueOnce({ data: { disableProductWithInventory: { success: true, message: 'ok' } } })
    await result.current.disable({ pId: 'p', inventory: 'KEEP' })
    expect(mockClient.cache.gc).toHaveBeenCalledTimes(1)
    expect(mockClient.refetchQueries).toHaveBeenCalledWith({ include: 'active' })
  })
})

describe('useInactiveInventory', () => {
  it('sin productos no consulta; al cambiar de página conserva lo anterior', () => {
    const query = useQuery as jest.Mock
    query.mockReturnValue({})
    expect(renderHook(() => useInactiveInventory(null)).result.current).toBeNull()
    expect(query.mock.calls[0][1]).toMatchObject({ skip: true })
    query.mockReturnValue({ previousData: { inactiveInventory: { products: 2 } } })
    expect(renderHook(() => useInactiveInventory(['p'])).result.current).toEqual({ products: 2 })
    expect(query.mock.lastCall[1]).toMatchObject({ skip: false, variables: { pIds: ['p'] } })
  })
})

describe('invalidateProductCache', () => {
  it('evicta catálogo/listas/detalle, hace gc y refetch de queries activas', () => {
    const evict = jest.fn()
    const client = {
      cache: { batch: jest.fn(({ update }: { update: (c: unknown) => void }) => update({ evict })), gc: jest.fn() },
      refetchQueries: jest.fn().mockResolvedValue([])
    }
    void invalidateProductCache(client as never)
    expect(evict.mock.calls.map(c => c[0].fieldName)).toEqual(['productFoodsAll', 'getCatProductsWithProduct', 'productFoodsOne', 'inactiveInventory'])
    expect(client.cache.gc).toHaveBeenCalled()
    expect(client.refetchQueries).toHaveBeenCalledWith({ include: 'active' })
  })
})
