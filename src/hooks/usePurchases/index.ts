import { useMutation, useQuery } from '@apollo/client'

import {
  APPROVE_PURCHASE_ORDER,
  CANCEL_PURCHASE_ORDER,
  CLOSE_PURCHASE_ORDER,
  CREATE_PURCHASE_ORDER,
  GET_PURCHASE_TREND,
  GET_PURCHASE_ORDER,
  GET_PURCHASE_ORDERS,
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
 * @param value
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

/** Clave de idempotencia por intento de guardado (se conserva al reintentar el mismo envío). */
export const newPurchaseRequestKey = (): string =>
  `po-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

export const usePurchaseOrders = ({ status = null, thirdPartyId = null, limit = 50, offset = 0 }: { status?: PurchaseOrderStatus | null, thirdPartyId?: string | null, limit?: number, offset?: number } = {}) => {
  const { data, loading, error, refetch } = useQuery(GET_PURCHASE_ORDERS, { variables: { status, thirdPartyId, limit, offset }, fetchPolicy: 'cache-and-network' })
  const page = data?.purchaseOrders
  return {
    items: (page?.items ?? EMPTY_LIST) as PurchaseOrder[],
    total: Number(page?.total ?? 0),
    errorMessage: page?.success === false ? String(page.message) : (error?.message ?? null),
    loading,
    refetch
  }
}

export const usePurchaseOrder = (id?: string | null) => {
  const { data, loading, refetch } = useQuery(GET_PURCHASE_ORDER, { variables: { id }, skip: !id, fetchPolicy: 'cache-and-network' })
  return { order: (data?.purchaseOrder?.order ?? null) as PurchaseOrder | null, loading, refetch }
}

/** Sin `limit` el servidor devuelve hasta 500 filas; `total` cuenta todas las coincidencias del filtro. */
export const useSupplierProducts = (filter: { thirdPartyId?: string | null, unitType?: InventoryUnitType | null, unitId?: string | null, unitIds?: string[] | null, search?: string | null, limit?: number | null, offset?: number | null }, skip = false) => {
  const { data, loading, error, refetch } = useQuery(GET_SUPPLIER_PRODUCTS, { variables: filter, skip, fetchPolicy: 'cache-and-network' })
  const items = (data?.supplierProducts?.items ?? EMPTY_LIST) as SupplierProduct[]
  return { items, total: Number(data?.supplierProducts?.total ?? items.length), loading, errorMessage: error?.message ?? (data?.supplierProducts?.success === false ? String(data.supplierProducts.message) : null), refetch }
}

export type SupplierProductSearchMode = 'NAME' | 'CODE'

export interface SupplierProductCandidate {
  id: string
  name: string
  sku: string | null
  barcode: string | null
  linked: boolean
}

export const useSupplierProductCandidates = (variables: { thirdPartyId: string, search: string, mode: SupplierProductSearchMode, after: string | null }, skip = false) => {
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

export const usePurchaseOrderMutations = () => {
  const refetchQueries = ['purchaseOrders', 'purchaseOrder']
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
    updatePurchaseOrder: async (id: string, input: PurchaseOrderInput) =>
      (await update({ variables: { id, input: toPurchaseOrderInput(input) } })).data?.updatePurchaseOrder as OrderResult,
    approvePurchaseOrder: async (id: string) => (await approve({ variables: { id } })).data?.approvePurchaseOrder as OrderResult,
    cancelPurchaseOrder: async (id: string, reason: string) => (await cancel({ variables: { id, reason } })).data?.cancelPurchaseOrder as OrderResult,
    closePurchaseOrder: async (id: string, reason: string) => (await close({ variables: { id, reason } })).data?.closePurchaseOrder as OrderResult,
    upsertSupplierProduct: async (input: { thirdPartyId: string, unitType: InventoryUnitType, unitId: string, supplierSku?: string | null, purchaseUnit?: string | null, conversionFactor?: number | null, preferred?: boolean, createOnly?: boolean }, { refetch = true } = {}) =>
      (await upsertSp({ variables: { input }, ...(refetch ? {} : { refetchQueries: [] }) })).data?.upsertSupplierProduct as PurchaseResult & { supplierProduct: SupplierProduct | null },
    removeSupplierProduct: async (id: string) => (await removeSp({ variables: { id } })).data?.removeSupplierProduct as PurchaseResult,
    saving: [createState, updateState, approveState, cancelState, closeState, upsertState, removeState].some(state => state.loading)
  }
}

export const usePurchaseTrend = (from: string, to: string, thirdPartyId?: string | null) => {
  const { data, loading, error, refetch } = useQuery(GET_PURCHASE_TREND, { variables: { from, to, thirdPartyId: thirdPartyId ?? null }, fetchPolicy: 'cache-and-network' })
  const result = data?.purchaseTrend
  return { items: (result?.items ?? EMPTY_LIST) as Array<{ date: string, purchases: string, credits: string, net: string }>, total: String(result?.total ?? '0.00'), loading, errorMessage: error?.message ?? (result?.success === false ? String(result.message) : null), refetch }
}
