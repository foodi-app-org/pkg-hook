import { gql, useApolloClient, useMutation, useQuery } from '@apollo/client'
import { useCallback, useRef } from 'react'

import { entryOutcome, type GraphQLErrorLike } from './helpers'
import { updateStockInApolloCache } from './useRestockProduct'

import type { InventoryUnitType } from '../usePurchases'

/** COUNT: sobrante de conteo · OPENING: ya las tenía · PRODUCTION: las preparó el negocio. */
export type InventoryEntryOrigin = 'COUNT' | 'OPENING' | 'PRODUCTION'
/** PREPARED: lo prepara el negocio · PURCHASED: se compra a un proveedor. */
export type ProductSupplyType = 'PREPARED' | 'PURCHASED'

export interface InventoryEntryContext {
  unitType: InventoryUnitType
  unitId: string
  stock: number
  managed: boolean
  /** Costo promedio (decimal como texto); null = sin costo. */
  averageCost: string | null
  uncostedUnits: number
  lastOrigin: string | null
  supplyType: ProductSupplyType | null
  hasRecipe: boolean
}

export interface InventoryEntryInput {
  unitType: InventoryUnitType
  unitId: string
  origin: InventoryEntryOrigin
  units: number
  unitCost?: string | null
  note?: string | null
}

export interface InventoryEntryResult {
  success: boolean
  message: string
  code?: string | null
  units?: number | null
  stock?: number | null
  unitCost?: string | null
  value?: string | null
  replayed?: boolean | null
  /** Sin respuesta del servidor: la entrada pudo aplicarse. Reintentar con los mismos datos no la duplica. */
  unknown?: boolean
}

export const GET_INVENTORY_ENTRY_CONTEXT = gql`
  query inventoryEntryContext($unitType: String!, $unitId: ID!) {
    inventoryEntryContext(unitType: $unitType, unitId: $unitId) {
      unitType unitId stock managed averageCost uncostedUnits lastOrigin supplyType hasRecipe
    }
  }
`

export const REGISTER_INVENTORY_ENTRY = gql`
  mutation registerInventoryEntry($input: RegisterInventoryEntryInput!) {
    registerInventoryEntry(input: $input) {
      success message code units stock unitCost value replayed
    }
  }
`

/** Consultas cuyo resultado cambia con una entrada: al retirarlas de la caché, las que estén en pantalla se piden de nuevo. */
const STALE_FIELDS = ['inventoryEntryContext', 'inventoryValuations', 'productStockMovements', 'productStockMovementsByMonth', 'getProductProfitability']

const newKey = (): string => typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
  ? crypto.randomUUID()
  : `entry-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`

/**
 * Lo que la pantalla necesita para ofrecer orígenes: existencias, costo promedio, tipo de producto y receta.
 * Siempre se lee del servidor: una venta o una compra lo cambian.
 * @param unit Unidad de inventario.
 * @param unit.unitType Tipo de unidad.
 * @param unit.unitId Identificador de la unidad.
 * @param root1 Opciones de la consulta.
 * @param root1.skip Omite la consulta.
 * @returns Contexto de la entrada y estado de la consulta.
 */
export const useInventoryEntryContext = (
  unit: { unitType: InventoryUnitType, unitId: string | null | undefined },
  { skip = false }: { skip?: boolean } = {}
) => {
  const { data, loading, error, refetch } = useQuery<{ inventoryEntryContext: InventoryEntryContext | null }>(GET_INVENTORY_ENTRY_CONTEXT, {
    variables: { unitType: unit.unitType, unitId: unit.unitId },
    skip: skip || !unit.unitId,
    fetchPolicy: 'cache-and-network',
    nextFetchPolicy: 'cache-first'
  })
  return { context: data?.inventoryEntryContext ?? null, loading, error, refetch }
}

/**
 * Registra una entrada con origen. La clave de idempotencia se conserva mientras no cambien los datos:
 * reintentar tras un corte de red no duplica las unidades. Se renueva al aplicarse o al cambiar la entrada.
 * @returns Función de registro y su estado de carga.
 */
export const useRegisterInventoryEntry = () => {
  const client = useApolloClient()
  const [mutate, { loading }] = useMutation<{ registerInventoryEntry: InventoryEntryResult | null }>(REGISTER_INVENTORY_ENTRY)
  const attempt = useRef<{ signature: string, key: string } | null>(null)

  const register = useCallback(async (input: InventoryEntryInput): Promise<InventoryEntryResult> => {
    const entry = { ...input, unitCost: input.unitCost || null, note: input.note?.trim() || null }
    const signature = JSON.stringify(entry)
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: newKey() }
    const currentAttempt = attempt.current
    try {
      const { data, errors } = await mutate({ variables: { input: { ...entry, idempotencyKey: currentAttempt.key } } })
      const result = entryOutcome(data?.registerInventoryEntry, errors)
      if (!result.success) return result
      // Si entretanto empezó otra entrada, su clave se conserva.
      if (attempt.current === currentAttempt) attempt.current = null
      const { stock } = result
      try {
        client.cache.batch({
          update: cache => {
            if (entry.unitType === 'PRODUCT' && typeof stock === 'number') {
              updateStockInApolloCache(cache, { pId: entry.unitId, manageStock: true, stock, previousStock: stock - entry.units })
            }
            for (const fieldName of STALE_FIELDS) cache.evict({ id: 'ROOT_QUERY', fieldName })
          }
        })
      } catch { /* La caché no es la fuente de verdad: la entrada ya quedó registrada. */ }
      return result
    } catch (error) {
      return entryOutcome(null, (error as { graphQLErrors?: readonly GraphQLErrorLike[] } | null)?.graphQLErrors)
    }
  }, [client, mutate])

  return [register, { loading }] as const
}
