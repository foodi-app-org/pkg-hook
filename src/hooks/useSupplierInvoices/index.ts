import { useMutation, useQuery } from '@apollo/client'

import { REGISTER_DIRECT_PURCHASE, GET_PENDING_RECEIPT_LINES, GET_SUPPLIER_INVOICES, REGISTER_SUPPLIER_CREDIT_NOTE, REGISTER_SUPPLIER_INVOICE, RETURN_GOODS_TO_SUPPLIER, VOID_SUPPLIER_INVOICE } from './queries'

import type { InventoryUnitType, PurchaseResult } from '../usePurchases'

/** Referencia estable: `?? []` crearía un arreglo nuevo por render y dispararía efectos en bucle. */
const EMPTY_LIST: never[] = []

export type SupplierDocKind = 'ELECTRONIC_INVOICE' | 'SUPPORT_DOCUMENT' | 'EQUIVALENT_DOCUMENT' | 'POS_TICKET'
export type PurchaseDestination = 'TAXED' | 'EXEMPT' | 'EXCLUDED'

export const SUPPLIER_DOC_KIND_LABEL: Readonly<Record<SupplierDocKind, string>> = {
  ELECTRONIC_INVOICE: 'Factura electrónica',
  SUPPORT_DOCUMENT: 'Documento soporte',
  EQUIVALENT_DOCUMENT: 'Documento equivalente (con NIT del comprador)',
  POS_TICKET: 'Tiquete POS'
}

export const DEDUCT_REASON_LABEL: Readonly<Record<string, string>> = {
  DEDUCTIBLE: 'IVA descontable',
  NO_TAX: 'Sin impuesto',
  DOC_NOT_SUPPORTING: 'El documento no soporta descontables: va al costo',
  NOT_VAT_FAMILY: 'No es IVA (INC u otro): va al costo',
  BUYER_NOT_VAT_RESPONSIBLE: 'El comercio no es responsable de IVA: va al costo',
  RESTAURANT_INC: 'Restaurante con INC: el IVA pagado va al costo',
  EXCLUDED_DESTINATION: 'Destinado a operaciones excluidas: va al costo'
}

export interface SupplierInvoiceLine {
  id: string
  lineNo: number
  receiptLineId: string
  unitType: InventoryUnitType
  unitId: string
  unitName: string | null
  qty: number
  unitPrice: string
  base: string
  taxCode: string | null
  destination: PurchaseDestination
  tax: string
  deductible: string
  nonRecoverable: string
  deductReason: string
  provisional: string
  costAdjustment: string
  soldAdjustment: string
}

export interface SupplierInvoice {
  id: string
  number: number
  thirdPartyId: string
  supplierName: string | null
  docKind: SupplierDocKind
  docPrefix: string
  docNumber: string
  cufe: string | null
  issueDate: string
  dueDate: string
  accountingDate: string
  status: 'POSTED' | 'VOIDED'
  subtotal: string
  tax: string
  deductible: string
  nonRecoverable: string
  total: string
  paid: string
  credited: string
  balance: string
  notes: string | null
  createdBy: string
  voidedBy: string | null
  voidedAt: string | null
  voidReason: string | null
  lines: SupplierInvoiceLine[]
}

export interface PendingReceiptLine {
  receiptId: string
  receiptNumber: number
  receiptLineId: string
  unitType: InventoryUnitType
  unitId: string
  unitName: string | null
  pending: number
  unitCost: string
}

export interface DirectPurchaseInput extends Omit<SupplierInvoiceInput, 'lines'> {
  lines: Array<Omit<SupplierInvoiceInput['lines'][number], 'receiptLineId'> & { unitType: InventoryUnitType, unitId: string }>
}

export interface SupplierInvoiceInput {
  thirdPartyId: string
  docKind: SupplierDocKind
  docPrefix?: string | null
  docNumber: string
  cufe?: string | null
  issueDate: string
  dueDate?: string | null
  notes?: string | null
  lines: Array<{ receiptLineId: string, qty: number, unitPrice: string, taxCode?: string | null, taxAmount?: string | null, destination?: PurchaseDestination | null }>
}

/**
 * Lista blanca del input.
 * @param value
 */
export const toSupplierInvoiceInput = (value: SupplierInvoiceInput): SupplierInvoiceInput => ({
  thirdPartyId: value.thirdPartyId,
  docKind: value.docKind,
  docPrefix: value.docPrefix ?? null,
  docNumber: value.docNumber,
  cufe: value.cufe ?? null,
  issueDate: value.issueDate,
  dueDate: value.dueDate ?? null,
  notes: value.notes ?? null,
  lines: value.lines.map(line => ({
    receiptLineId: line.receiptLineId, qty: line.qty, unitPrice: line.unitPrice, taxCode: line.taxCode ?? null, taxAmount: line.taxAmount ?? null, destination: line.destination ?? null
  }))
})

export const useSupplierInvoices = ({ status = null, thirdPartyId = null, onlyOpen = null, limit = 50, offset = 0 }: { status?: 'POSTED' | 'VOIDED' | null, thirdPartyId?: string | null, onlyOpen?: boolean | null, limit?: number, offset?: number } = {}) => {
  const { data, loading, error, refetch } = useQuery(GET_SUPPLIER_INVOICES, { variables: { status, thirdPartyId, onlyOpen, limit, offset }, fetchPolicy: 'cache-and-network' })
  const payload = data?.supplierInvoices
  return {
    items: (payload?.items ?? EMPTY_LIST) as SupplierInvoice[],
    total: Number(payload?.total ?? 0),
    loading,
    errorMessage: error?.message ?? (payload && !payload.success ? payload.message as string : null),
    refetch
  }
}

export const usePendingReceiptLines = (thirdPartyId?: string | null) => {
  const { data, loading, refetch } = useQuery(GET_PENDING_RECEIPT_LINES, { variables: { thirdPartyId }, skip: !thirdPartyId, fetchPolicy: 'cache-and-network' })
  return { items: (data?.pendingReceiptLines?.items ?? EMPTY_LIST) as PendingReceiptLine[], loading, refetch }
}

export const useSupplierInvoiceMutations = () => {
  const refetchQueries = ['supplierInvoices', 'pendingReceiptLines', 'goodsReceipts', 'inventoryValuations']
  const [direct, directState] = useMutation(REGISTER_DIRECT_PURCHASE, { refetchQueries })
  const [register, registerState] = useMutation(REGISTER_SUPPLIER_INVOICE, { refetchQueries })
  const [voidInvoice, voidState] = useMutation(VOID_SUPPLIER_INVOICE, { refetchQueries })
  type InvoiceResult = PurchaseResult & { invoice: SupplierInvoice | null }
  return {
    registerDirectPurchase: async (idempotencyKey: string, input: DirectPurchaseInput) =>
      (await direct({ variables: { idempotencyKey, input: { thirdPartyId: input.thirdPartyId, docKind: input.docKind, docPrefix: input.docPrefix ?? null, docNumber: input.docNumber, cufe: input.cufe ?? null, issueDate: input.issueDate, dueDate: input.dueDate ?? null, notes: input.notes ?? null, lines: input.lines.map(line => ({ unitType: line.unitType, unitId: line.unitId, qty: line.qty, unitPrice: line.unitPrice, taxCode: line.taxCode ?? null, taxAmount: line.taxAmount ?? null, destination: line.destination ?? null })) } } })).data?.registerDirectPurchase as InvoiceResult,
    registerSupplierInvoice: async (idempotencyKey: string, input: SupplierInvoiceInput) =>
      (await register({ variables: { idempotencyKey, input: toSupplierInvoiceInput(input) } })).data?.registerSupplierInvoice as InvoiceResult,
    voidSupplierInvoice: async (id: string, reason: string) => (await voidInvoice({ variables: { id, reason } })).data?.voidSupplierInvoice as InvoiceResult,
    saving: directState.loading || registerState.loading || voidState.loading
  }
}

/** F10: nota crédito del proveedor (qty > 0 devolución física; qty = 0 rebaja con `base`) y devolución sin facturar. */
export const useSupplierCreditMutations = () => {
  const refetchQueries = ['supplierInvoices', 'supplierPayables', 'pendingReceiptLines', 'goodsReceipts', 'inventoryValuations']
  const [credit, creditState] = useMutation(REGISTER_SUPPLIER_CREDIT_NOTE, { refetchQueries })
  const [returnGoods, returnState] = useMutation(RETURN_GOODS_TO_SUPPLIER, { refetchQueries })
  return {
    registerSupplierCreditNote: async (idempotencyKey: string, input: { invoiceId: string, docNumber: string, issueDate: string, reason: string, lines: Array<{ invoiceLineId: string, qty: number, base?: string | null }> }) =>
      (await credit({ variables: { idempotencyKey, input: { ...input, lines: input.lines.map(line => ({ invoiceLineId: line.invoiceLineId, qty: line.qty, base: line.base ?? null })) } } })).data?.registerSupplierCreditNote as PurchaseResult & { creditNote: { id: string, number: number, total: string } | null },
    returnGoodsToSupplier: async (idempotencyKey: string, receiptLineId: string, qty: number, reason: string) =>
      (await returnGoods({ variables: { idempotencyKey, receiptLineId, qty, reason } })).data?.returnGoodsToSupplier as PurchaseResult & { cost: string | null },
    saving: creditState.loading || returnState.loading
  }
}
