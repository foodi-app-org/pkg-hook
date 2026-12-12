'use client'

import { useQuery } from '@apollo/client'

import { GET_SALE_CANCELLATION_FOLLOW_UPS } from './queries'

import type { SaleCancellationFollowUp } from './types'

/**
 * Bandeja de cancelaciones que requieren a una persona: confirmar con el operador, conciliar con el
 * proveedor, registrar la nota crédito, recuperar o revisar. Solo lectura.
 * @param options Opciones de la consulta.
 * @param options.enabled Desactiva la consulta (p. ej. sin permiso).
 * @param options.limit Máximo de operaciones (1–200).
 * @returns Operaciones pendientes, estado de carga, error y refetch.
 */
export function useSaleCancellationFollowUps(options: { enabled?: boolean, limit?: number } = {}) {
  const query = useQuery<{ getSaleCancellationFollowUps: SaleCancellationFollowUp[] }, { limit?: number }>(
    GET_SALE_CANCELLATION_FOLLOW_UPS, {
      variables: { limit: options.limit ?? 100 },
      skip: options.enabled === false,
      fetchPolicy: 'network-only',
      nextFetchPolicy: 'cache-first',
      errorPolicy: 'none'
    })
  return {
    followUps: query.data?.getSaleCancellationFollowUps ?? [],
    loading: query.loading,
    error: query.error ?? null,
    refetch: query.refetch
  }
}
