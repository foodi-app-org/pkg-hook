import { useMutation, useQuery } from '@apollo/client'

import { REGISTER_DIRECT_PURCHASE, GET_PENDING_RECEIPT_LINES, GET_SUPPLIER_INVOICE_SUMMARY, GET_SUPPLIER_INVOICE_TAX_PREVIEW, GET_SUPPLIER_INVOICES, REGISTER_SUPPLIER_CREDIT_NOTE, REGISTER_SUPPLIER_INVOICE, RETURN_GOODS_TO_SUPPLIER, VOID_SUPPLIER_INVOICE } from './queries'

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
  EXCLUDED_DESTINATION: 'Destinado a operaciones excluidas: va al costo',
  PENDING_DESTINATION: 'Falta indicar cómo vendes el producto'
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
 * @param value Factura en edición.
 * @returns Datos admitidos al registrar la factura.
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

export type SupplierInvoiceDueState = 'OVERDUE' | 'DUE_SOON' | 'CURRENT'
export type SupplierInvoiceSortKey = 'number' | 'issueDate' | 'dueDate' | 'total' | 'balance'

export interface SupplierInvoicesFilter {
  purchaseOrderId?: string | null
  status?: 'POSTED' | 'VOIDED' | null
  thirdPartyId?: string | null
  onlyOpen?: boolean | null
  /** Número interno (#12), documento del proveedor (FE-1001, CUFE) o proveedor (nombre, razón social, NIT). */
  search?: string | null
  dueState?: SupplierInvoiceDueState | null
  /** Fecha contable desde/hasta (AAAA-MM-DD, inclusivas): la que agrupa la tendencia de compras. */
  accountingFrom?: string | null
  accountingTo?: string | null
  sortBy?: SupplierInvoiceSortKey | null
  sortDir?: 'ASC' | 'DESC' | null
  limit?: number
  offset?: number
  skip?: boolean
}

/**
 * Facturas paginadas y filtradas en el servidor. Mientras llega una página nueva se conservan los datos
 * anteriores (`previousData`), sin parpadeo; Apollo descarta respuestas de variables que ya no están activas.
 * @param filter
 * @param filter.status
 * @param filter.thirdPartyId
 * @param filter.purchaseOrderId Orden asociada a las líneas de recepción facturadas.
 * @param filter.onlyOpen
 * @param filter.search
 * @param filter.dueState
 * @param filter.accountingFrom
 * @param filter.accountingTo
 * @param filter.sortBy
 * @param filter.sortDir
 * @param filter.limit
 * @param filter.offset
 * @param filter.skip
 * @returns Página actual, total y estado de carga.
 */
export const useSupplierInvoices = ({ status = null, thirdPartyId = null, purchaseOrderId = null, onlyOpen = null, search = null, dueState = null, accountingFrom = null, accountingTo = null, sortBy = null, sortDir = null, limit = 50, offset = 0, skip = false }: SupplierInvoicesFilter = {}) => {
  const { data, previousData, loading, error, refetch } = useQuery(GET_SUPPLIER_INVOICES, {
    variables: { status, thirdPartyId, purchaseOrderId, onlyOpen, search: search?.trim() || null, dueState, accountingFrom, accountingTo, sortBy, sortDir, limit, offset },
    fetchPolicy: 'cache-and-network',
    nextFetchPolicy: 'cache-first',
    notifyOnNetworkStatusChange: true,
    skip
  })
  const payload = (data ?? previousData)?.supplierInvoices
  return {
    items: (payload?.items ?? EMPTY_LIST) as SupplierInvoice[],
    total: Number(payload?.total ?? 0),
    loading,
    /** Hay datos visibles y se está actualizando: indicador discreto, no esqueleto. */
    refreshing: loading && Boolean(payload),
    errorMessage: error?.message ?? (data?.supplierInvoices && !data.supplierInvoices.success ? data.supplierInvoices.message as string : null),
    refetch
  }
}

export interface SupplierInvoiceSummary {
  asOf: string
  dueSoonDays: number
  openBalance: string
  openCount: number
  overdueBalance: string
  overdueCount: number
  dueSoonBalance: string
  dueSoonCount: number
}

/**
 * Saldos abiertos de facturas a hoy (acumulados, no del periodo).
 * @param options
 * @param options.dueSoonDays
 * @param options.skip
 * @returns Resumen o null mientras carga.
 */
export const useSupplierInvoiceSummary = ({ dueSoonDays = null, skip = false }: { dueSoonDays?: number | null, skip?: boolean } = {}) => {
  const { data, loading, error, refetch } = useQuery(GET_SUPPLIER_INVOICE_SUMMARY, { variables: { asOf: null, dueSoonDays }, fetchPolicy: 'cache-and-network', skip })
  const payload = data?.supplierInvoiceSummary
  return {
    summary: (payload?.summary ?? null) as SupplierInvoiceSummary | null,
    loading,
    errorMessage: error?.message ?? (payload && !payload.success ? String(payload.message) : null),
    refetch
  }
}

export interface SupplierInvoiceTaxPreviewLine {
  key: string
  base: string
  computed: string
  declared: string | null
  tax: string
  difference: string
  withinTolerance: boolean
  deductible: string
  nonRecoverable: string
  deductReason: string
  /** La destinación cambia el tratamiento del impuesto: el registro la exige. */
  destinationRequired: boolean
  /** Código de rechazo del registro; con rechazo el impuesto de la línea no entra a los totales. */
  issue: string | null
}

export interface SupplierInvoiceTaxPreview {
  tolerance: string
  subtotal: string
  /** Impuestos válidos (sin los de líneas rechazadas). */
  tax: string
  deductible: string
  nonRecoverable: string
  /** Impuesto válido cuyo tratamiento espera la destinación. */
  pendingTax: string
  /** Impuesto de líneas que el registro rechazaría; no suma al total. */
  excludedTax: string
  total: string
  /** Hay rechazos o destinaciones pendientes: el total no es definitivo. */
  provisional: boolean
  /** Responsabilidad de IVA del proveedor a la fecha de emisión; null sin proveedor o sin perfil. */
  supplierVatResponsible: boolean | null
  lines: SupplierInvoiceTaxPreviewLine[]
}

export interface SupplierInvoiceTaxPreviewInput {
  thirdPartyId?: string | null
  docKind: SupplierDocKind
  issueDate: string
  lines: Array<{ key: string, qty: number, unitPrice: string, taxCode?: string | null, taxAmount?: string | null, destination?: PurchaseDestination | null }>
}

/**
 * Vista previa tributaria con las reglas del registro (no escribe). `input` null = sin consulta.
 * Quien llama debe pasar un input estable (memoizado o con debounce) para no consultar en cada tecla.
 * @param input
 * @returns Vista previa o null.
 */
type TaxPreviewPayload = { success: boolean, message?: string | null, preview?: SupplierInvoiceTaxPreview | null }

/**
 * Vista previa vigente y su error. Mientras carga se conserva `previousData`; con error se descarta,
 * porque corresponde a otras líneas y no debe usarse para marcar ni bloquear.
 * @param input
 * @param data
 * @param previousData
 * @param error
 * @returns Vista previa y mensaje de error.
 */
export const selectTaxPreview = (
  input: SupplierInvoiceTaxPreviewInput | null,
  data: { supplierInvoiceTaxPreview?: TaxPreviewPayload | null } | undefined,
  previousData: { supplierInvoiceTaxPreview?: TaxPreviewPayload | null } | undefined,
  error: { message: string } | undefined
): { preview: SupplierInvoiceTaxPreview | null, errorMessage: string | null } => {
  const payload = (data ?? previousData)?.supplierInvoiceTaxPreview
  return {
    preview: input && input.lines.length > 0 && !error ? payload?.preview ?? null : null,
    errorMessage: error?.message ?? (payload && !payload.success ? String(payload.message) : null)
  }
}

export const useSupplierInvoiceTaxPreview = (input: SupplierInvoiceTaxPreviewInput | null) => {
  const { data, previousData, loading, error, refetch } = useQuery(GET_SUPPLIER_INVOICE_TAX_PREVIEW, {
    variables: { input: input ? {
      thirdPartyId: input.thirdPartyId ?? null,
      docKind: input.docKind,
      issueDate: input.issueDate,
      lines: input.lines.map(line => ({ key: line.key, qty: line.qty, unitPrice: line.unitPrice, taxCode: line.taxCode ?? null, taxAmount: line.taxAmount ?? null, destination: line.destination ?? null }))
    } : null },
    skip: !input || input.lines.length === 0,
    fetchPolicy: 'cache-and-network'
  })
  return { ...selectTaxPreview(input, data, previousData, error), loading, refetch }
}

export const usePendingReceiptLines = (thirdPartyId?: string | null) => {
  const { data, loading, refetch } = useQuery(GET_PENDING_RECEIPT_LINES, { variables: { thirdPartyId }, skip: !thirdPartyId, fetchPolicy: 'cache-and-network' })
  return { items: (data?.pendingReceiptLines?.items ?? EMPTY_LIST) as PendingReceiptLine[], loading, refetch }
}

export const useSupplierInvoiceMutations = () => {
  const refetchQueries = ['supplierInvoices', 'supplierPayables', 'pendingReceiptLines', 'goodsReceipts', 'goodsReceiptsSummary', 'goodsReceiptMovements', 'inventoryValuations', 'supplierInvoiceSummary', 'purchaseTrend']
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

/**
 * Nota crédito del proveedor por devolución física o rebaja y devolución sin facturar.
 * @returns Operaciones de nota crédito y devolución, junto con su estado de guardado.
 */
export const useSupplierCreditMutations = () => {
  const refetchQueries = ['supplierInvoices', 'supplierPayables', 'pendingReceiptLines', 'goodsReceipts', 'goodsReceiptsSummary', 'goodsReceiptMovements', 'inventoryValuations', 'supplierInvoiceSummary', 'purchaseTrend']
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
