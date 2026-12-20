import { useLazyQuery, useMutation, useQuery } from '@apollo/client'

import { GET_GOODS_RECEIPT, GET_GOODS_RECEIPT_MOVEMENTS, GET_GOODS_RECEIPTS, GET_GOODS_RECEIPTS_SUMMARY, GET_INVENTORY_VALUATIONS, OPEN_INVENTORY_VALUATION, RECEIVE_GOODS, REVERSE_GOODS_RECEIPT } from './queries'

import type { InventoryUnitType, PurchaseResult } from '../usePurchases'

/** Referencia estable: `?? []` crearía un arreglo nuevo por render y dispararía efectos en bucle. */
const EMPTY_LIST: never[] = []

export interface GoodsReceiptLine {
  id: string
  lineNo: number
  purchaseOrderLineId: string | null
  unitType: InventoryUnitType
  unitId: string
  unitName: string | null
  qty: number
  /** Cantidad pedida en la OC; null en recepción directa. */
  qtyOrdered: number | null
  /** Costo unitario sin impuestos descontables; provisional hasta la factura del proveedor. */
  unitCost: string
  cost: string
  qtyInvoiced: number
  qtyReturned: number
  /** Recibido − facturado − devuelto (0 si la recepción fue revertida). */
  qtyPending: number
  /** Valor exacto de las pendientes al costo recibido, calculado en el servidor ("0.00" si no está registrada). */
  pendingValue: string
  lotCode: string | null
  expiresAt: string | null
}

export type GoodsReceiptStatus = 'POSTED' | 'REVERSED'
/** Derivado en el servidor a partir de las líneas. */
export type GoodsReceiptBillingStatus = 'NOT_INVOICED' | 'PARTIALLY_INVOICED' | 'INVOICED' | 'RETURNED' | 'NOT_APPLICABLE'
export type GoodsReceiptSort = 'NUMBER' | 'DATE' | 'COST'

export interface GoodsReceipt {
  id: string
  number: number
  thirdPartyId: string
  supplierName: string | null
  purchaseOrderId: string | null
  purchaseOrderNumber: number | null
  status: GoodsReceiptStatus
  units: number
  invoicedUnits: number
  returnedUnits: number
  pendingUnits: number
  /** Valor exacto de las unidades por facturar al costo recibido, calculado en el servidor ("0.00" si no está registrada). */
  pendingValue: string
  billingStatus: GoodsReceiptBillingStatus
  receivedAt: string
  accountingDate: string
  notes: string | null
  cost: string
  createdBy: string
  reversedBy: string | null
  reversedAt: string | null
  reverseReason: string | null
  lines: GoodsReceiptLine[]
}

export interface GoodsReceiptLineInput {
  purchaseOrderLineId?: string | null
  unitType: InventoryUnitType
  unitId: string
  qty: number
  unitCost?: string | null
  lotCode?: string | null
  expiresAt?: string | null
}

export interface GoodsReceiptInput {
  thirdPartyId: string
  purchaseOrderId?: string | null
  notes?: string | null
  lines: GoodsReceiptLineInput[]
}

export interface InventoryValuation {
  unitType: InventoryUnitType
  unitId: string
  qtyOnHand: number
  value: string | null
  averageCost: string | null
  costSource: 'VALUED' | 'PROVISIONAL'
  opened: boolean
}

/**
 * Lista blanca: solo los campos que el backend acepta.
 * @param value Recepción en edición.
 * @returns Datos admitidos por la operación de recepción.
 */
export const toGoodsReceiptInput = (value: GoodsReceiptInput): GoodsReceiptInput => ({
  thirdPartyId: value.thirdPartyId,
  purchaseOrderId: value.purchaseOrderId ?? null,
  notes: value.notes ?? null,
  lines: value.lines.map(line => ({
    purchaseOrderLineId: line.purchaseOrderLineId ?? null,
    unitType: line.unitType,
    unitId: line.unitId,
    qty: line.qty,
    unitCost: line.unitCost ?? null,
    lotCode: line.lotCode ?? null,
    expiresAt: line.expiresAt ?? null
  }))
})

/** Filtros compartidos por la lista y el resumen; todos se aplican en el servidor. */
export interface GoodsReceiptFilters {
  thirdPartyId?: string | null
  purchaseOrderId?: string | null
  /** Número de recepción, número de OC o nombre del proveedor. */
  search?: string | null
  /** Fecha contable AAAA-MM-DD, inclusiva. */
  from?: string | null
  to?: string | null
  pendingInvoice?: boolean | null
}

export interface GoodsReceiptsSummary {
  total: number
  posted: number
  reversed: number
  receivedValue: string
  pendingUnits: number
  pendingValue: string
}

export interface GoodsReceiptMovement {
  id: string
  kind: 'RECEIPT' | 'REVERSAL' | 'RETURN'
  unitType: InventoryUnitType | null
  unitId: string
  unitName: string | null
  delta: number
  unitCost: string | null
  value: string | null
  createdAt: string
  reference: number | null
  note: string | null
}

const filterVariables = (filters: GoodsReceiptFilters) => ({
  thirdPartyId: filters.thirdPartyId ?? null,
  purchaseOrderId: filters.purchaseOrderId ?? null,
  search: filters.search?.trim() || null,
  from: filters.from ?? null,
  to: filters.to ?? null,
  pendingInvoice: filters.pendingInvoice ? true : null
})

export const useGoodsReceipts = ({
  status = null, sort = 'NUMBER', direction = 'DESC', limit = 50, offset = 0, skip = false, ...filters
}: GoodsReceiptFilters & { status?: GoodsReceiptStatus | null, sort?: GoodsReceiptSort, direction?: 'ASC' | 'DESC', limit?: number, offset?: number, skip?: boolean } = {}) => {
  const { data, previousData, loading, error, refetch } = useQuery(GET_GOODS_RECEIPTS, {
    variables: { status, ...filterVariables(filters), sort, direction, limit, offset },
    fetchPolicy: 'cache-and-network',
    notifyOnNetworkStatusChange: true,
    skip
  })
  // Mientras llega la página nueva se conserva la anterior: sin parpadeo a vacío al paginar o filtrar.
  // Con error no: la página anterior pertenece a otros filtros y se mostraría como si fuera el resultado.
  const payload = (error ? data : data ?? previousData)?.goodsReceipts
  return {
    items: (payload?.items ?? EMPTY_LIST) as GoodsReceipt[],
    total: Number(payload?.total ?? 0),
    loading,
    /** true hasta la primera respuesta: distingue la carga inicial de una lista vacía. */
    initialLoading: loading && !payload,
    errorMessage: error?.message ?? (payload && !payload.success ? payload.message as string : null),
    refetch
  }
}

export const useGoodsReceiptsSummary = (filters: GoodsReceiptFilters = {}, skip = false) => {
  const { data, previousData, loading, error, refetch } = useQuery(GET_GOODS_RECEIPTS_SUMMARY, { variables: filterVariables(filters), fetchPolicy: 'cache-and-network', skip })
  const payload = (error ? data : data ?? previousData)?.goodsReceiptsSummary
  return {
    summary: (payload?.success ? payload.summary : null) as GoodsReceiptsSummary | null,
    loading,
    errorMessage: error?.message ?? (payload && !payload.success ? payload.message as string : null),
    refetch
  }
}

export const useGoodsReceiptMovements = (id: string | null) => {
  const { data, loading, error } = useQuery(GET_GOODS_RECEIPT_MOVEMENTS, { variables: { id }, skip: !id, fetchPolicy: 'cache-and-network' })
  const payload = data?.goodsReceiptMovements
  return {
    items: (payload?.items ?? EMPTY_LIST) as GoodsReceiptMovement[],
    loading,
    errorMessage: error?.message ?? (payload && !payload.success ? payload.message as string : null)
  }
}

/**
 * Lectura puntual de una recepción desde el servidor (p. ej. tras devolver, cuando ya no está en la página filtrada).
 * @returns `loadGoodsReceipt(id)`: la recepción vigente o null si el servidor la rechaza; lanza ante error de red/GraphQL.
 */
export const useGoodsReceiptLoader = () => {
  const [load, { loading }] = useLazyQuery(GET_GOODS_RECEIPT, { fetchPolicy: 'network-only' })
  return {
    loadGoodsReceipt: async (id: string) => {
      const { data, error } = await load({ variables: { id } })
      if (error) {throw error}
      const payload = data?.goodsReceipt
      return (payload?.success ? payload.receipt : null) as GoodsReceipt | null
    },
    loading
  }
}

export const useInventoryValuations = (units: Array<{ unitType: InventoryUnitType, unitId: string }>, skip = false) => {
  const { data, loading, refetch } = useQuery(GET_INVENTORY_VALUATIONS, { variables: { units }, skip: skip || units.length === 0, fetchPolicy: 'cache-and-network' })
  return { items: (data?.inventoryValuations?.items ?? EMPTY_LIST) as InventoryValuation[], loading, refetch }
}

export const useGoodsReceiptMutations = () => {
  const refetchQueries = ['goodsReceipts', 'goodsReceiptsSummary', 'goodsReceiptMovements', 'purchaseOrders', 'purchaseOrder', 'purchaseOrderSummary', 'inventoryValuations']
  const [receive, receiveState] = useMutation(RECEIVE_GOODS, { refetchQueries })
  const [reverse, reverseState] = useMutation(REVERSE_GOODS_RECEIPT, { refetchQueries })
  const [open, openState] = useMutation(OPEN_INVENTORY_VALUATION, { refetchQueries: ['inventoryValuations'] })
  type ReceiptResult = PurchaseResult & { receipt: GoodsReceipt | null }
  return {
    receiveGoods: async (idempotencyKey: string, input: GoodsReceiptInput) =>
      (await receive({ variables: { idempotencyKey, input: toGoodsReceiptInput(input) } })).data?.receiveGoods as ReceiptResult,
    reverseGoodsReceipt: async (id: string, reason: string) => (await reverse({ variables: { id, reason } })).data?.reverseGoodsReceipt as ReceiptResult,
    openInventoryValuation: async (idempotencyKey: string, lines: Array<{ unitType: InventoryUnitType, unitId: string, unitCost: string }>) =>
      (await open({ variables: { idempotencyKey, lines } })).data?.openInventoryValuation as PurchaseResult & { value: string | null, units: number | null, replayed: boolean | null },
    saving: [receiveState, reverseState, openState].some(state => state.loading)
  }
}
