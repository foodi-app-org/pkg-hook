import { GET_ONE_SALE } from '../useSales/queries'

import { mapInboxDetail, type InboxCommercialDetail, type InboxSaleSnapshot } from './commercial'

import type { ApolloClient, NormalizedCacheObject } from '@apollo/client'

/**
 * Shares one request per store/reference/version across repeated expansions.
 * @param client - Authenticated Apollo client.
 * @param idStore - Active store scope.
 * @returns A bounded, retryable loader of historical details.
 */
export function createInboxDetailLoader(client: ApolloClient<NormalizedCacheObject>, idStore: string) {
  const requests = new Map<string, { version: string, promise: Promise<InboxCommercialDetail> }>()
  return (reference: string, version: string): Promise<InboxCommercialDetail> => {
    if (idStore === '' || reference.trim() === '') return Promise.reject(new Error('Selecciona un comercio y una venta.'))
    const cached = requests.get(reference)
    if (cached?.version === version) return cached.promise
    const promise = client.query<{
      getOneSalesStore?: { success: boolean, message?: string, data?: InboxSaleSnapshot | null }
    }>({ query: GET_ONE_SALE, variables: { pCodeRef: reference }, fetchPolicy: 'network-only', errorPolicy: 'none' }).then(response => {
      const result = response.data?.getOneSalesStore
      const sale = result?.data
      if (result?.success !== true || (sale === null || sale === undefined)) throw new Error(result?.message ?? 'No se pudo consultar la venta.')
      if (sale.idStore !== idStore || sale.pCodeRef !== reference) throw new Error('La venta no corresponde al comercio seleccionado.')
      return mapInboxDetail(sale)
    }).catch((error: unknown) => {
      if (requests.get(reference)?.promise === promise) requests.delete(reference)
      throw error
    })
    requests.set(reference, { version, promise })
    if (requests.size > 100) {
      const oldest = requests.keys().next().value
      if (oldest !== undefined) requests.delete(oldest)
    }
    return promise
  }
}
