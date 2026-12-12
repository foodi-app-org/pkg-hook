import { useMutation, useQuery } from '@apollo/client'

import { GET_GOODS_RECEIPTS, GET_INVENTORY_VALUATIONS, OPEN_INVENTORY_VALUATION, RECEIVE_GOODS, REVERSE_GOODS_RECEIPT } from './queries'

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
  /** Costo unitario sin impuestos descontables; provisional hasta la factura del proveedor. */
  unitCost: string
  cost: string
  qtyInvoiced: number
  qtyReturned: number
  lotCode: string | null
  expiresAt: string | null
}

export interface GoodsReceipt {
  id: string
  number: number
  thirdPartyId: string
  supplierName: string | null
  purchaseOrderId: string | null
  status: 'POSTED' | 'REVERSED'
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
 * @param value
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

export const useGoodsReceipts = ({ status = null, thirdPartyId = null, purchaseOrderId = null, limit = 50, offset = 0 }: { status?: 'POSTED' | 'REVERSED' | null, thirdPartyId?: string | null, purchaseOrderId?: string | null, limit?: number, offset?: number } = {}) => {
  const { data, loading, error, refetch } = useQuery(GET_GOODS_RECEIPTS, { variables: { status, thirdPartyId, purchaseOrderId, limit, offset }, fetchPolicy: 'cache-and-network' })
  const payload = data?.goodsReceipts
  return {
    items: (payload?.items ?? EMPTY_LIST) as GoodsReceipt[],
    total: Number(payload?.total ?? 0),
    loading,
    errorMessage: error?.message ?? (payload && !payload.success ? payload.message as string : null),
    refetch
  }
}

export const useInventoryValuations = (units: Array<{ unitType: InventoryUnitType, unitId: string }>, skip = false) => {
  const { data, loading, refetch } = useQuery(GET_INVENTORY_VALUATIONS, { variables: { units }, skip: skip || units.length === 0, fetchPolicy: 'cache-and-network' })
  return { items: (data?.inventoryValuations?.items ?? EMPTY_LIST) as InventoryValuation[], loading, refetch }
}

export const useGoodsReceiptMutations = () => {
  const refetchQueries = ['goodsReceipts', 'purchaseOrders', 'purchaseOrder', 'inventoryValuations']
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
