import { useQuery } from '@apollo/client'

import { GET_ALL_COUNT_SALES } from './queries'

/**
 * Número de ventas de hoy. Se refresca por nombre (`getTodaySales`) desde
 * `refreshFinancialViews`; useQuery ya lo guarda en caché.
 * @param root0 - Opciones.
 * @param root0.skip - Sin permiso de ventas no consulta.
 * @returns [cantidad, { loading, error }]
 */
export const useTotalSales = ({ skip = false }: { skip?: boolean } = {}) => {
  const { data, loading, error } = useQuery(GET_ALL_COUNT_SALES, {
    skip,
    fetchPolicy: 'cache-and-network',
    notifyOnNetworkStatusChange: true,
    nextFetchPolicy: 'cache-first'
  })

  const count: number = typeof data?.getTodaySales === 'number' ? data.getTodaySales : 0
  return [count, { loading, error }] as const
}
