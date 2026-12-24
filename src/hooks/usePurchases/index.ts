import { useLazyQuery, useMutation, useQuery } from '@apollo/client'
import { useCallback } from 'react'

import {
  APPROVE_PURCHASE_ORDER,
  CANCEL_PURCHASE_ORDER,
  CLOSE_PURCHASE_ORDER,
  CREATE_PURCHASE_ORDER,
  GET_PURCHASE_TREND,
  GET_PURCHASE_ORDER,
  GET_PURCHASE_ORDERS,
  GET_PURCHASE_ORDER_SUMMARY,
  GET_SUPPLIER_PRODUCT_CANDIDATES,
  GET_SUPPLIER_PRODUCTS,
  REMOVE_SUPPLIER_PRODUCT,
  UPDATE_PURCHASE_ORDER,
  UPSERT_SUPPLIER_PRODUCT
} from './queries'

/** Referencia estable: `?? []` crearía un arreglo nuevo por render y dispararía efectos en bucle. */
const EMPTY_LIST: never[] = []

export type PurchaseOrderStatus = 'DRAFT' | 'APPROVED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CLOSED' | 'CANCELLED'
export type InventoryUnitType = 'PRODUCT' | 'EXTRA'

export const PURCHASE_ORDER_STATUS_LABEL: Readonly<Record<PurchaseOrderStatus, string>> = {
  DRAFT: 'Borrador',
  APPROVED: 'Aprobada',
  PARTIALLY_RECEIVED: 'Recibida parcialmente',
  RECEIVED: 'Recibida',
  CLOSED: 'Cerrada',
  CANCELLED: 'Cancelada'
}

export interface PurchaseOrderLine {
  id: string
  lineNo: number
  unitType: InventoryUnitType
  unitId: string
  unitName: string | null
  description: string | null
  qtyOrdered: number
  qtyReceived: number
  qtyInvoiced: number
  unitPrice: string
  taxCode: string | null
  base: string
  tax: string
}

export interface PurchaseOrder {
  id: string
  number: number
  thirdPartyId: string
  supplierName: string | null
  status: PurchaseOrderStatus
  issueDate: string
  expectedDate: string | null
  notes: string | null
  currency: string
  subtotal: string
  tax: string
  total: string
  createdBy: string
  approvedBy: string | null
  approvedAt: string | null
  closedBy: string | null
  closedAt: string | null
  closeReason: string | null
  /** Versión del documento. */
  updatedAt?: string | null
  createdAt: string
  lines: PurchaseOrderLine[]
}

export interface PurchaseOrderLineInput {
  unitType: InventoryUnitType
  unitId: string
  qty: number
  /** Decimal en pesos, máximo dos decimales. */
  unitPrice: string
  taxCode?: string | null
  description?: string | null
}

export interface PurchaseOrderInput {
  thirdPartyId: string
  expectedDate?: string | null
  notes?: string | null
  lines: PurchaseOrderLineInput[]
}

export interface SupplierProduct {
  id: string
  thirdPartyId: string
  supplierName: string | null
  unitType: InventoryUnitType
  unitId: string
  unitName: string | null
  supplierSku: string | null
  purchaseUnit: string | null
  conversionFactor: number
  lastCost: string | null
  preferred: boolean
  updatedAt: string
}

export interface PurchaseResult {
  success: boolean
  message: string | null
  code: string | null
}

/**
 * Lista blanca de PurchaseOrderInput: nunca reenviar campos de lectura (lección RT-08-01).
 * @param value Borrador de la orden.
 * @returns Datos admitidos al crear o editar la orden.
 */
export const toPurchaseOrderInput = (value: PurchaseOrderInput): PurchaseOrderInput => ({
  thirdPartyId: value.thirdPartyId,
  expectedDate: value.expectedDate || null,
  notes: value.notes || null,
  lines: value.lines.map(line => ({
    unitType: line.unitType,
    unitId: line.unitId,
    qty: line.qty,
    unitPrice: String(line.unitPrice),
    taxCode: line.taxCode || null,
    description: line.description || null
  }))
})

/**
 * Genera la clave de idempotencia por intento de guardado.
 * @returns Clave que se conserva al reintentar el mismo envío.
 */
export const newPurchaseRequestKey = (): string =>
  `po-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

export interface PurchaseOrderSummary {
  asOf: string
  total: number
  draft: number
  approved: number
  partiallyReceived: number
  received: number
  closed: number
  cancelled: number
  /** Subconjunto de aprobadas o parciales, según el día del comercio. */
  overdue: number
}

interface OrderScope {
  thirdPartyId?: string | null
  search?: string | null
  skip?: boolean
}

export const usePurchaseOrderSummary = ({ thirdPartyId = null, search = null, skip = false }: OrderScope = {}) => {
  const { data, loading, error, refetch } = useQuery(GET_PURCHASE_ORDER_SUMMARY, {
    variables: { thirdPartyId, search: search?.trim() || null }, fetchPolicy: 'cache-and-network', skip
  })
  const payload = data?.purchaseOrderSummary
  return {
    summary: (payload?.success ? payload.summary : null) as PurchaseOrderSummary | null,
    loading,
    errorMessage: error?.message ?? (payload?.success === false ? String(payload.message) : null),
    refetch
  }
}

export const usePurchaseOrders = ({
  status = null, thirdPartyId = null, search = null, overdueOnly = false, limit = 50, offset = 0, skip = false
}: OrderScope & { status?: PurchaseOrderStatus | null, overdueOnly?: boolean, limit?: number, offset?: number } = {}) => {
  const { data, loading, error, refetch } = useQuery(GET_PURCHASE_ORDERS, {
    variables: { status, thirdPartyId, search: search?.trim() || null, overdueOnly, limit, offset },
    fetchPolicy: 'cache-and-network', notifyOnNetworkStatusChange: true, skip
  })
  const page = data?.purchaseOrders
  return {
    items: (page?.items ?? EMPTY_LIST) as PurchaseOrder[],
    total: Number(page?.total ?? 0),
    initialLoading: loading && !page,
    errorMessage: page?.success === false ? String(page.message) : (error?.message ?? null),
    loading,
    refetch
  }
}

export const usePurchaseOrder = (id?: string | null) => {
  const { data, loading, error, refetch } = useQuery(GET_PURCHASE_ORDER, { variables: { id }, skip: !id, fetchPolicy: 'cache-and-network' })
  return {
    order: (data?.purchaseOrder?.order ?? null) as PurchaseOrder | null,
    errorMessage: error?.message ?? (data?.purchaseOrder?.success === false ? String(data.purchaseOrder.message) : null),
    loading, refetch
  }
}

/**
 * Sin `limit` el servidor devuelve hasta 500 filas; `total` cuenta todas las coincidencias del filtro.
 * @param filter
 * @param filter.thirdPartyId
 * @param filter.unitType
 * @param filter.unitId
 * @param filter.unitIds
 * @param filter.search
 * @param filter.limit
 * @param filter.offset
 * @param skip
 * @returns Productos del proveedor, total sin paginar, estado de la consulta y función para actualizarla.
 */
export const useSupplierProducts = (filter: { thirdPartyId?: string | null, unitType?: InventoryUnitType | null, unitId?: string | null, unitIds?: string[] | null, search?: string | null, limit?: number | null, offset?: number | null }, skip = false) => {
  const { data, loading, error, refetch } = useQuery(GET_SUPPLIER_PRODUCTS, { variables: filter, skip, fetchPolicy: 'cache-and-network' })
  const items = (data?.supplierProducts?.items ?? EMPTY_LIST) as SupplierProduct[]
  return { items, total: Number(data?.supplierProducts?.total ?? items.length), loading, errorMessage: error?.message ?? (data?.supplierProducts?.success === false ? String(data.supplierProducts.message) : null), refetch }
}

/** NAME: prefijo de nombre. CODE: SKU o código exacto. ANY: cualquiera de los dos en un solo campo. */
export type SupplierProductSearchMode = 'NAME' | 'CODE' | 'ANY'

export interface SupplierProductCandidate {
  id: string
  name: string
  sku: string | null
  barcode: string | null
  linked: boolean
  /** Nombre de archivo guardado; null si el producto no tiene imagen. */
  image?: string | null
  categoryId?: string | null
  categoryName?: string | null
}

/**
 * Página de 25 productos activos para agregar a un proveedor.
 * @param variables Filtros de la página.
 * @param variables.thirdPartyId Proveedor.
 * @param variables.search Texto; vacío explora el catálogo en orden alfabético.
 * @param variables.mode NAME, CODE o ANY.
 * @param variables.after Cursor de la página siguiente.
 * @param variables.categoryId Acota a una categoría.
 * @param skip No consultar.
 * @returns Productos, cursor siguiente, estado y refetch.
 */
export const useSupplierProductCandidates = (variables: { thirdPartyId: string, search: string, mode: SupplierProductSearchMode, after: string | null, categoryId?: string | null }, skip = false) => {
  const { data, loading, error, refetch } = useQuery(GET_SUPPLIER_PRODUCT_CANDIDATES, {
    variables,
    skip,
    // No conservar cada combinación de búsqueda y página en la caché global.
    fetchPolicy: 'no-cache',
    notifyOnNetworkStatusChange: true
  })
  const result = data?.supplierProductCandidates
  return {
    items: (result?.items ?? EMPTY_LIST) as SupplierProductCandidate[],
    nextCursor: (result?.nextCursor ?? null) as string | null,
    loading,
    errorMessage: error?.message ?? (result?.success === false ? String(result.message) : null),
    refetch
  }
}

/**
 * Búsqueda puntual por SKU o código de barras exacto (modo CODE) para el lector de códigos.
 * Ignora categoría y página: un código se encuentra aunque la lista visible esté filtrada.
 * @returns `lookup(thirdPartyId, code)`: productos con ese código (puede haber varios) o el error; nunca rechaza.
 */
export const useSupplierProductCodeLookup = () => {
  const [run] = useLazyQuery(GET_SUPPLIER_PRODUCT_CANDIDATES, { fetchPolicy: 'no-cache' })
  const lookup = useCallback(async (thirdPartyId: string, code: string): Promise<{ items: SupplierProductCandidate[], errorMessage: string | null }> => {
    try {
      const { data, error } = await run({ variables: { thirdPartyId, search: code, mode: 'CODE', after: null, categoryId: null } })
      const result = data?.supplierProductCandidates
      const errorMessage = error?.message ?? (result?.success === false ? String(result.message) : null)
      return { items: errorMessage ? EMPTY_LIST as SupplierProductCandidate[] : (result?.items ?? EMPTY_LIST) as SupplierProductCandidate[], errorMessage }
    } catch (error) {
      return { items: EMPTY_LIST as SupplierProductCandidate[], errorMessage: error instanceof Error ? error.message : 'No se pudo buscar el código.' }
    }
  }, [run])
  return { lookup }
}

export const usePurchaseOrderMutations = () => {
  const refetchQueries = ['purchaseOrders', 'purchaseOrder', 'purchaseOrderSummary']
  const [create, createState] = useMutation(CREATE_PURCHASE_ORDER, { refetchQueries })
  const [update, updateState] = useMutation(UPDATE_PURCHASE_ORDER, { refetchQueries })
  const [approve, approveState] = useMutation(APPROVE_PURCHASE_ORDER, { refetchQueries })
  const [cancel, cancelState] = useMutation(CANCEL_PURCHASE_ORDER, { refetchQueries })
  const [close, closeState] = useMutation(CLOSE_PURCHASE_ORDER, { refetchQueries })
  const [upsertSp, upsertState] = useMutation(UPSERT_SUPPLIER_PRODUCT, { refetchQueries: ['supplierProducts'] })
  const [removeSp, removeState] = useMutation(REMOVE_SUPPLIER_PRODUCT, { refetchQueries: ['supplierProducts'] })
  type OrderResult = PurchaseResult & { order: PurchaseOrder | null }
  return {
    createPurchaseOrder: async (idempotencyKey: string, input: PurchaseOrderInput) =>
      (await create({ variables: { idempotencyKey, input: toPurchaseOrderInput(input) } })).data?.createPurchaseOrder as OrderResult,
    /**
     * `expectedUpdatedAt`: versión que vio quien edita; si otra persona la cambió, el servidor responde PURCHASE_ORDER_CHANGED.
     * @param id Orden de compra.
     * @param input Datos nuevos.
     * @param expectedUpdatedAt Versión que vio quien edita.
     * @returns Resultado de la actualización.
     */
    updatePurchaseOrder: async (id: string, input: PurchaseOrderInput, expectedUpdatedAt?: string | null) =>
      (await update({ variables: { id, input: toPurchaseOrderInput(input), expectedUpdatedAt } })).data?.updatePurchaseOrder as OrderResult,
    approvePurchaseOrder: async (id: string, expectedUpdatedAt?: string | null) => (await approve({ variables: { id, expectedUpdatedAt } })).data?.approvePurchaseOrder as OrderResult,
    cancelPurchaseOrder: async (id: string, reason: string) => (await cancel({ variables: { id, reason } })).data?.cancelPurchaseOrder as OrderResult,
    closePurchaseOrder: async (id: string, reason: string, expectedUpdatedAt?: string | null) => (await close({ variables: { id, reason, expectedUpdatedAt } })).data?.closePurchaseOrder as OrderResult,
    upsertSupplierProduct: async (input: { thirdPartyId: string, unitType: InventoryUnitType, unitId: string, supplierSku?: string | null, purchaseUnit?: string | null, conversionFactor?: number | null, preferred?: boolean, createOnly?: boolean, expectedUpdatedAt?: string }, { refetch = true } = {}) =>
      (await upsertSp({ variables: { input }, ...(refetch ? {} : { refetchQueries: [] }) })).data?.upsertSupplierProduct as PurchaseResult & { supplierProduct: SupplierProduct | null },
    removeSupplierProduct: async (id: string) => (await removeSp({ variables: { id } })).data?.removeSupplierProduct as PurchaseResult,
    saving: [createState, updateState, approveState, cancelState, closeState, upsertState, removeState].some(state => state.loading)
  }
}

export const usePurchaseTrend = (from: string, to: string, thirdPartyId?: string | null) => {
  const { data, loading, error, refetch } = useQuery(GET_PURCHASE_TREND, { variables: { from, to, thirdPartyId: thirdPartyId ?? null }, fetchPolicy: 'cache-and-network' })
  const result = data?.purchaseTrend
  return { items: (result?.items ?? EMPTY_LIST) as Array<{ date: string, purchases: string, credits: string, net: string }>, total: String(result?.total ?? '0.00'), purchases: String(result?.purchases ?? '0.00'), credits: String(result?.credits ?? '0.00'), loading, errorMessage: error?.message ?? (result?.success === false ? String(result.message) : null), refetch }
}
