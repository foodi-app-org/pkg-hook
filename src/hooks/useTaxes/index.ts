import { useQuery } from '@apollo/client'
import { useEffect, useState } from 'react'

import { autoRefreshGate } from '../../utils/refreshGate'

import { subscribeRefetchOnFocus, toTaxReportVariables } from './helpers'
import { GET_STORE_TAX_PROFILE, GET_TAX_CATEGORIES, GET_TAX_REPORT, GET_UNCLASSIFIED_PRODUCTS } from './queries'

export * from './helpers'
export { GET_STORE_TAX_PROFILE, GET_TAX_CATEGORIES, GET_TAX_REPORT, GET_UNCLASSIFIED_PRODUCTS } from './queries'

export interface TaxCategory {
  code: string
  label: string
  /** IVA | INC | NONE */
  family: string
  /** PERCENT | PER_UNIT */
  kind: string
  dianCode?: string | null
  deductible: boolean
  rate?: number | null
  amountPerUnit?: number | null
  /** C6: EXPIRED | EXPIRING | STALE | RENEWAL_DUE; null = tarifa al día. */
  alert?: string | null
  /** Fecha civil YYYY-MM-DD del fin de vigencia o de certificación que origina el aviso. */
  alertUntil?: string | null
}

export interface StoreTaxProfile {
  taxEnabled: boolean
  /** RESTAURANT_INC | RETAIL_IVA */
  activity?: string | null
  /** Origen de `activity`: CONFIG (ajuste) | MERCHANT (CIIU del perfil legal) | null. */
  activitySource?: 'CONFIG' | 'MERCHANT' | string | null
  /** CIIU principal del perfil legal. */
  primaryActivityCode?: string | null
  primaryActivityName?: string | null
  /** Origen de `regime`: MERCHANT (perfil legal) | null. */
  regimeSource?: string | null
  /** RESPONSABLE_IVA | NO_RESPONSABLE_IVA | REGIMEN_SIMPLE */
  regime?: string | null
  /** C1: responsable de IVA efectivo (declarado en el perfil legal o derivado del régimen). */
  vatResponsible?: boolean | null
  /** C3: productor de bienes exentos declarado (null = sin declarar). */
  exemptProducer?: boolean | null
  defaultTaxCode?: string | null
  pricesIncludeTax?: boolean | null
  deliveryTaxable: boolean
}

interface TaxQueryOptions {
  skip?: boolean
  /** R9.08: refresca al volver a la ventana/pestaña (POS abierto mientras cambia la configuración fiscal). */
  refetchOnFocus?: boolean
}

// R9.08: refetch al enfocar la ventana o al volver visible la pestaña, como mucho una vez cada
// AUTO_REFRESH_MIN_MS por consulta entre todos los consumidores (foco y visibilitychange llegan juntos).
const useRefetchOnFocus = (enabled: boolean, refetch: () => Promise<unknown>, gateKey: string) => {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') return undefined
    return subscribeRefetchOnFocus({ window, document }, refetch, () => autoRefreshGate.tryAcquire(gateKey))
  }, [enabled, refetch, gateKey])
}

/**
 * Política al montar: revalida contra el servidor solo si nadie lo hizo hace menos de AUTO_REFRESH_MIN_MS;
 * si no, sirve la caché (que la pantalla de configuración actualiza con refetchQueries al guardar).
 * Sin caché, 'cache-first' también va a la red.
 * @param gateKey clave de la consulta en autoRefreshGate.
 * @param skip consulta omitida: no consume el turno de relectura.
 * @returns política estable durante la vida del componente.
 */
const useMountFetchPolicy = (gateKey: string, skip: boolean) =>
  useState<'cache-and-network' | 'cache-first'>(() =>
    !skip && autoRefreshGate.tryAcquire(gateKey) ? 'cache-and-network' : 'cache-first'
  )[0]

// Catálogo fiscal con la tasa vigente hoy (R9.08: revalida al montar/enfocar, limitado por autoRefreshGate).
export const useTaxCategories = ({ skip = false, refetchOnFocus = false }: TaxQueryOptions = {}) => {
  const fetchPolicy = useMountFetchPolicy('taxCategories', skip)
  const { data, loading, error, refetch } = useQuery<{ taxCategories: TaxCategory[] }>(GET_TAX_CATEGORIES, {
    skip,
    fetchPolicy
  })
  useRefetchOnFocus(refetchOnFocus && !skip, refetch, 'taxCategories')
  return { categories: data?.taxCategories ?? [], loading, error, refetch }
}

// Perfil fiscal efectivo de la tienda (configuración + régimen del perfil legal).
export const useStoreTaxProfile = ({ skip = false, refetchOnFocus = false }: TaxQueryOptions = {}) => {
  const { data, loading, error, refetch } = useQuery<{ storeTaxProfile: StoreTaxProfile | null }>(
    GET_STORE_TAX_PROFILE,
    { skip, fetchPolicy: useMountFetchPolicy('storeTaxProfile', skip) }
  )
  useRefetchOnFocus(refetchOnFocus && !skip, refetch, 'storeTaxProfile')
  return { profile: data?.storeTaxProfile ?? null, loading, error, refetch }
}

/** R9.10 (ARC-3): scalar GraphQL `Money`, monto decimal exacto en texto ("1234.50"). Nunca sumar con `+`. */
export type Money = string

export interface TaxReportRow {
  taxCode: string
  label: string
  /** IVA | INC | BOLSA (tributo DIAN 22) | NONE | UNKNOWN */
  family: string
  kind: string
  rate: number
  salesBase: Money
  salesTax: Money
  refundBase: Money
  refundTax: Money
  netBase: Money
  netTax: Money
  saleCount: number
}

export interface TaxReport {
  /** Días civiles de Colombia (YYYY-MM-DD), inclusivos. */
  from: string
  to: string
  refundsIncluded: boolean
  rows: TaxReportRow[]
  totals: {
    netBase: Money
    netTax: Money
    byFamily: Array<{ family: string, netTax: Money }>
  }
  /** R3.03: cuadre contra el diario (2408 IVA; 2495 INC + bolsas) en los mismos días de Colombia. */
  reconciliation?: TaxReconciliation | null
  /** D-13: vendido sin código de impuesto en ningún nivel (solo ventas); null = no se pudo comprobar. */
  unclassified: TaxUnclassifiedSummary | null
}

export interface TaxUnclassifiedSummary {
  label: string
  base: Money
  lineCount: number
  saleCount: number
}

export interface TaxReconciliationLine {
  /** TAX_PAYABLE_VAT | TAX_PAYABLE_INC */
  concept: string
  accountCode: string | null
  families: string[]
  reportNetTax: Money
  ledgerNetTax: Money
  /** reportNetTax − ledgerNetTax */
  difference: Money
  /** Impuesto de ventas cobradas en otro periodo (+ ventas del periodo cobradas fuera, − cobros de ventas de otro periodo); null si no se calculó. */
  timingAdjustment: Money | null
  /** difference − timingAdjustment; null si no se calculó. */
  unexplainedDifference: Money | null
}

export interface TaxReconciliation {
  balanced: boolean
  explanation: string | null
  /** Advertencia de comparación (p. ej. IVA e INC en la misma cuenta: comparar el total). */
  warning: string | null
  lines: TaxReconciliationLine[]
}

interface TaxReportOptions extends TaxQueryOptions {
  /** Día civil de Bogotá YYYY-MM-DD (inclusivo). */
  from: string
  /** Día civil de Bogotá YYYY-MM-DD (inclusivo). */
  to: string
}

// Reporte fiscal por tarifa del periodo (requiere finance.read), en días de Bogotá. Rango inválido → no consulta.
export const useTaxReport = ({ from, to, skip = false }: TaxReportOptions) => {
  const variables = toTaxReportVariables(from, to)
  const { data, loading, error, refetch } = useQuery<{ taxReport: TaxReport }>(GET_TAX_REPORT, {
    variables: variables ?? undefined,
    skip: skip || variables === null,
    fetchPolicy: 'cache-and-network',
    notifyOnNetworkStatusChange: true
  })
  return { report: data?.taxReport ?? null, loading, error, refetch }
}

export interface UnclassifiedProducts {
  total: number
  page: number
  max: number
  inheritedTaxCode: string | null
  taxEnabled: boolean
  products: Array<{ pId: string, pName: string }>
}

// R4.01: cuántos productos heredan la categoría por defecto de la tienda (sin taxCode propio).
export const useUnclassifiedProducts = ({ skip = false, page = 1, max = 5 }: TaxQueryOptions & { page?: number, max?: number } = {}) => {
  const { data, loading, error, refetch } = useQuery<{ unclassifiedProducts: UnclassifiedProducts | null }>(
    GET_UNCLASSIFIED_PRODUCTS,
    { skip, variables: { page, max }, fetchPolicy: 'cache-and-network' }
  )
  return { unclassified: data?.unclassifiedProducts ?? null, loading, error, refetch }
}
