import { GET_ONE_SALE } from '../useSales/queries'

import { createInboxDetailLoader } from './loadDetails'

import type { ApolloClient, NormalizedCacheObject } from '@apollo/client'

const result = { data: { getOneSalesStore: { success: true, data: { idStore: 'store-1', pCodeRef: 'T-1', shoppingCarts: [] } } } }
const makeClient = (query: jest.Mock) => ({ query }) as unknown as ApolloClient<NormalizedCacheObject>

it('comparte solicitudes concurrentes y reutiliza el resultado por referencia y versión', async () => {
  const query = jest.fn().mockResolvedValue(result)
  const load = createInboxDetailLoader(makeClient(query), 'store-1')
  const first = load('T-1', 'v1')
  expect(load('T-1', 'v1')).toBe(first)
  await first
  await load('T-1', 'v1')
  expect(query).toHaveBeenCalledTimes(1)
  expect(query.mock.calls[0][0].query).toBe(GET_ONE_SALE)
  expect(query.mock.calls[0][0].variables).toEqual({ pCodeRef: 'T-1' })
  await load('T-1', 'v2')
  expect(query).toHaveBeenCalledTimes(2)
})

it('permite reintentar un fallo y rechaza datos de otra tienda', async () => {
  const query = jest.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(result)
  const load = createInboxDetailLoader(makeClient(query), 'store-1')
  await expect(load('T-1', 'v1')).rejects.toThrow('Offline')
  await expect(load('T-1', 'v1')).resolves.toMatchObject({ products: [] })
  const foreign = createInboxDetailLoader(makeClient(query), 'store-2')
  await expect(foreign('T-1', 'v1')).rejects.toThrow('comercio')
})
