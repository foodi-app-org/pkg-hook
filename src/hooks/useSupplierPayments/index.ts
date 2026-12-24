import { gql, useMutation, useQuery } from '@apollo/client'

import type { PurchaseResult } from '../usePurchases'

/** Referencia estable: `?? []` crearía un arreglo nuevo por render y dispararía efectos en bucle. */
const EMPTY_LIST: never[] = []

const PAYMENT_FIELDS = 'id number thirdPartyId supplierName method amount applied unapplied accountingDate reference status createdBy voidReason sessionId applications { id invoiceId invoiceNumber amount status advanceBatch }'

const GET_SUPPLIER_PAYMENTS = gql`
  query supplierPayments($thirdPartyId: ID, $limit: Int, $offset: Int) {
    supplierPayments(thirdPartyId: $thirdPartyId, limit: $limit, offset: $offset) { success message code total items { ${PAYMENT_FIELDS} } }
  }
`
const GET_SUPPLIER_PAYABLES = gql`
  query supplierPayables($asOf: String, $search: String, $bucket: String, $thirdPartyId: ID, $limit: Int, $offset: Int) {
    supplierPayables(asOf: $asOf, search: $search, bucket: $bucket, thirdPartyId: $thirdPartyId, limit: $limit, offset: $offset) {
      success message code total
      items { thirdPartyId supplierName tradeName document current days1to30 days31to60 days61to90 over90 overdue openInvoices advances ledgerPayable ledgerAdvances reconciled invoiceCount expenseCount oldestDueDate }
      summary { current days1to30 days31to60 days61to90 over90 total overdue advances suppliersWithBalance suppliersWithAdvances unreconciled }
    }
  }
`
/** Asientos del pago (fuente SUPPLIER_PAYMENT). Requiere permiso de lectura contable; sin él, el cliente puede responder `journalEntries: null` sin error ni red (no es lista vacía). */
const GET_SUPPLIER_PAYMENT_LEDGER = gql`
  query supplierPaymentLedger($sourceId: String) {
    journalEntries(sourceId: $sourceId, limit: 10) { id number sourceType accountingDate description status totalDebit totalCredit lines { lineNo accountCode accountName debit credit memo } }
  }
`
const GET_SETTLEMENT_QUOTE = gql`
  query supplierSettlementQuote($thirdPartyId: ID!, $sessionId: ID!, $amount: String!) {
    supplierSettlementQuote(thirdPartyId: $thirdPartyId, sessionId: $sessionId, amount: $amount) {
      success message code
      quote { amount debt cashUnit representable difference options { kind available blockedReason cash bank applied pending advance } }
    }
  }
`
const GET_PAYMENT_SETTLEMENT = gql`
  query supplierPaymentSettlement($paymentId: ID!) {
    supplierPaymentSettlement(paymentId: $paymentId) {
      success message code
      settlement { resolution debt cash bank applied pending advance advanceReason createdBy createdAt payments { id number method amount status reference sessionId } }
    }
  }
`
const PAY_SUPPLIER = gql`
  mutation paySupplier($idempotencyKey: String!, $input: SupplierPaymentInput!) { paySupplier(idempotencyKey: $idempotencyKey, input: $input) { success message code payment { ${PAYMENT_FIELDS} } } }
`
const APPLY_SUPPLIER_ADVANCE = gql`
  mutation applySupplierAdvance($paymentId: ID!, $idempotencyKey: String, $applications: [PaymentApplicationInput!]!) { applySupplierAdvance(paymentId: $paymentId, idempotencyKey: $idempotencyKey, applications: $applications) { success message code payment { ${PAYMENT_FIELDS} } } }
`
const VOID_SUPPLIER_PAYMENT = gql`
  mutation voidSupplierPayment($id: ID!, $reason: String!, $returnSessionId: ID, $advanceBatch: ID) { voidSupplierPayment(id: $id, reason: $reason, returnSessionId: $returnSessionId, advanceBatch: $advanceBatch) { success message code cashReturned payment { ${PAYMENT_FIELDS} } } }
`

export interface SupplierPayment {
  id: string
  number: number
  thirdPartyId: string
  supplierName: string | null
  method: 'CASH' | 'BANK'
  amount: string
  applied: string
  unapplied: string
  accountingDate: string
  reference: string | null
  status: 'POSTED' | 'VOIDED'
  createdBy: string
  voidReason: string | null
  /** Caja de donde salió el efectivo; nulo por banco. */
  sessionId?: string | null
  /** `advanceBatch`: anticipo aplicado después del pago; las de un mismo lote se deshacen juntas. */
  applications: Array<{ id: string, invoiceId: string, invoiceNumber: number | null, amount: string, status: string, advanceBatch?: string | null }>
}

export interface SupplierPayable {
  thirdPartyId: string
  supplierName: string | null
  current: string
  days1to30: string
  days31to60: string
  days61to90: string
  over90: string
  openInvoices: string
  advances: string
  ledgerPayable: string
  ledgerAdvances: string
  reconciled: boolean
  tradeName: string | null
  document: string | null
  overdue: string
  /** Facturas de proveedor con saldo (pagables desde Cuentas por pagar). */
  invoiceCount: number
  /** Gastos a crédito con saldo (se pagan desde Gastos). */
  expenseCount: number
  oldestDueDate: string | null
}

export interface SupplierPayablesSummary {
  current: string
  days1to30: string
  days31to60: string
  days61to90: string
  over90: string
  total: string
  overdue: string
  advances: string
  suppliersWithBalance: number
  suppliersWithAdvances: number
  unreconciled: number
}

export type SupplierPayableBucket = 'CURRENT' | 'OVERDUE' | 'D1_30' | 'D31_60' | 'D61_90' | 'OVER_90' | 'ADVANCES' | 'UNRECONCILED'

export interface SupplierPayablesFilter {
  asOf?: string | null
  search?: string | null
  bucket?: SupplierPayableBucket | null
  thirdPartyId?: string | null
  limit?: number
  offset?: number
  skip?: boolean
}

export interface SupplierPaymentLedgerEntry {
  id: string
  number: number
  sourceType: string
  accountingDate: string
  description: string
  status: string
  totalDebit: string
  totalCredit: string
  lines: Array<{ lineNo: number, accountCode: string, accountName: string, debit: string, credit: string, memo: string | null }>
}

export interface SupplierPaymentInput {
  thirdPartyId: string
  /** MIXED: `cashAmount` sale de la caja y el resto por banco, en una sola operación. */
  method: 'CASH' | 'BANK' | 'MIXED'
  amount: string
  cashAmount?: string | null
  sessionId?: string | null
  reference?: string | null
  /** MIXED: soporte de la transferencia. */
  bankReference?: string | null
  applications?: Array<{ invoiceId: string, amount: string }> | null
  /** Obligatorio si el valor supera lo aplicado: reconoce el anticipo por su valor exacto y con motivo. */
  advance?: { amount: string, reason: string } | null
}

export type SupplierSettlementOptionKind = 'EXACT' | 'MIXED' | 'TRANSFER' | 'ROUND_DOWN' | 'ROUND_UP' | 'ADJUSTMENT'

export interface SupplierSettlementOption {
  kind: SupplierSettlementOptionKind
  available: boolean
  blockedReason: string | null
  cash: string
  bank: string
  applied: string
  pending: string
  advance: string
}

export interface SupplierSettlementQuote {
  amount: string
  /** Saldo de las facturas abiertas del proveedor. */
  debt: string
  cashUnit: string
  representable: boolean
  /** Parte del valor que no se puede entregar en efectivo. */
  difference: string
  options: SupplierSettlementOption[]
}

/** Cómo se liquidó un pago al registrarlo; no cambia después. */
export interface SupplierPaymentSettlement {
  resolution: 'EXACT' | 'PARTIAL' | 'MIXED' | 'ADVANCE'
  debt: string
  cash: string
  bank: string
  applied: string
  pending: string
  advance: string
  advanceReason: string | null
  createdBy: string
  createdAt: string
  payments: Array<Pick<SupplierPayment, 'id' | 'number' | 'method' | 'amount' | 'status' | 'reference' | 'sessionId'>>
}

/**
 * Pagos a proveedor paginados. `errorMessage` distingue una consulta fallida (red o `success: false`) de una lista vacía:
 * la vista nunca debe mostrar «No hay pagos» cuando la petición falló.
 * @returns página de pagos, estados de carga y error, y `refetch`.
 * @param root0
 * @param root0.thirdPartyId
 * @param root0.limit
 * @param root0.offset
 * @param root0.skip
 */
export const useSupplierPayments = ({ thirdPartyId = null, limit = 50, offset = 0, skip = false }: { thirdPartyId?: string | null, limit?: number, offset?: number, skip?: boolean } = {}) => {
  const { data, previousData, loading, error, refetch } = useQuery(GET_SUPPLIER_PAYMENTS, {
    variables: { thirdPartyId, limit, offset }, fetchPolicy: 'cache-and-network', nextFetchPolicy: 'cache-first', notifyOnNetworkStatusChange: true, skip
  })
  const payload = (data ?? previousData)?.supplierPayments
  const failed = data?.supplierPayments && !data.supplierPayments.success ? String(data.supplierPayments.message ?? 'No se pudieron cargar los pagos') : null
  return {
    items: (payload?.items ?? EMPTY_LIST) as SupplierPayment[],
    total: Number(payload?.total ?? 0),
    loading,
    /** Hay datos visibles y se está actualizando: indicador discreto, no esqueleto. */
    refreshing: loading && Boolean(payload),
    errorMessage: error?.message ?? failed,
    networkError: Boolean(error?.networkError),
    refetch
  }
}

/**
 * Cartera por proveedor (antigüedad, anticipos y conciliación) con búsqueda, filtro y paginación en servidor.
 * `summary` cubre toda la cartera; `errorMessage` separa fallo de resultado vacío.
 * @returns filas de la página, total filtrado, resumen global, estados de carga y error, y `refetch`.
 * @param root0
 * @param root0.asOf
 * @param root0.search
 * @param root0.bucket
 * @param root0.thirdPartyId
 * @param root0.limit
 * @param root0.offset
 * @param root0.skip
 */
export const useSupplierPayables = ({ asOf = null, search = null, bucket = null, thirdPartyId = null, limit = 25, offset = 0, skip = false }: SupplierPayablesFilter = {}) => {
  const { data, previousData, loading, error, refetch } = useQuery(GET_SUPPLIER_PAYABLES, {
    variables: { asOf, search: search?.trim() || null, bucket, thirdPartyId, limit, offset },
    fetchPolicy: 'cache-and-network', nextFetchPolicy: 'cache-first', notifyOnNetworkStatusChange: true, skip
  })
  const payload = (data ?? previousData)?.supplierPayables
  const failed = data?.supplierPayables && !data.supplierPayables.success ? String(data.supplierPayables.message ?? 'No se pudo calcular la cartera') : null
  return {
    items: (payload?.items ?? EMPTY_LIST) as SupplierPayable[],
    total: Number(payload?.total ?? 0),
    summary: (payload?.summary ?? null) as SupplierPayablesSummary | null,
    loading,
    refreshing: loading && Boolean(payload),
    errorMessage: error?.message ?? failed,
    networkError: Boolean(error?.networkError),
    refetch
  }
}

/**
 * Trazabilidad contable de un pago: asientos cuyo origen es el pago. Solo consulta cuando hay `paymentId` y no `skip`.
 * `journalEntries: null` sin error (operación denegada o no resuelta) se expone como `errorMessage`, no como lista vacía.
 * @param paymentId pago a consultar; null no consulta.
 * @param options opciones de consulta.
 * @param options.skip no consultar (p. ej. sin permiso de lectura contable).
 * @returns asientos del pago, carga, error y `refetch`.
 */
export const useSupplierPaymentLedger = (paymentId: string | null, { skip = false }: { skip?: boolean } = {}) => {
  const { data, loading, error, refetch } = useQuery(GET_SUPPLIER_PAYMENT_LEDGER, { variables: { sourceId: paymentId }, skip: skip || !paymentId, fetchPolicy: 'cache-and-network' })
  const unresolved = Boolean(data) && !Array.isArray(data?.journalEntries) ? 'No se pudo consultar el asiento contable' : null
  return { entries: (data?.journalEntries ?? EMPTY_LIST) as SupplierPaymentLedgerEntry[], loading, errorMessage: error?.message ?? unresolved, refetch }
}

/**
 * Opciones para pagar un valor en efectivo desde una caja. Siempre va al servidor: la deuda y el efectivo cambian.
 * La respuesta de otro valor, proveedor o caja no se expone (`quote` es null hasta que llega la vigente).
 * @param input proveedor, caja y valor; null no consulta.
 * @returns opciones, carga, error y `refetch`.
 */
export const useSupplierSettlementQuote = (input: { thirdPartyId: string, sessionId: string, amount: string } | null) => {
  const { data, loading, error, refetch } = useQuery(GET_SETTLEMENT_QUOTE, {
    variables: input ?? undefined, skip: input === null, fetchPolicy: 'network-only', notifyOnNetworkStatusChange: true
  })
  const payload = loading || input === null ? null : data?.supplierSettlementQuote
  return {
    quote: (payload?.quote ?? null) as SupplierSettlementQuote | null,
    loading,
    errorMessage: input === null ? null : error?.message ?? (payload && !payload.success ? String(payload.message ?? 'No se pudieron calcular las opciones de pago') : null),
    refetch
  }
}

/**
 * Rastro de cómo se liquidó un pago. `settlement` null sin error = pago anterior a este registro.
 * @param paymentId pago a consultar; null no consulta.
 * @returns liquidación, carga y error.
 */
export const useSupplierPaymentSettlement = (paymentId: string | null) => {
  const { data, loading, error } = useQuery(GET_PAYMENT_SETTLEMENT, { variables: { paymentId }, skip: !paymentId, fetchPolicy: 'cache-and-network' })
  const payload = data?.supplierPaymentSettlement
  return {
    settlement: (payload?.settlement ?? null) as SupplierPaymentSettlement | null,
    loading,
    errorMessage: error?.message ?? (payload && !payload.success ? String(payload.message ?? 'No se pudo consultar la liquidación') : null)
  }
}

/** `cashReturned`: false si la caja ya había revertido ese efectivo y no volvió a entrar. */
type PaymentResult = PurchaseResult & { payment: SupplierPayment | null, cashReturned?: boolean | null }

/**
 * Normaliza la respuesta de una mutación con `errorPolicy: 'all'`: el cliente no lanza ante errores GraphQL.
 * - Con datos: el resultado del resolver.
 * - Sin datos y con `errors`: el servidor respondió y no ejecutó la mutación → resultado definitivo `success: false` con el mensaje real.
 * - Sin datos ni errores: `undefined` (respuesta ausente, resultado incierto).
 * @param result respuesta de `mutate`.
 * @param result.data datos de la mutación.
 * @param result.errors errores GraphQL devueltos por el servidor.
 * @param field campo raíz de la mutación.
 * @returns resultado del resolver, error definitivo o `undefined` si es incierto.
 */
const settlePayment = (result: { data?: Record<string, unknown> | null, errors?: ReadonlyArray<{ message: string, extensions?: Record<string, unknown> }> }, field: string): PaymentResult | undefined => {
  const value = result.data?.[field]
  if (value) {return value as PaymentResult}
  const first = result.errors?.[0]
  if (!first) {return undefined}
  const code = first.extensions?.code
  return { success: false, code: typeof code === 'string' ? code : 'GRAPHQL_ERROR', message: first.message, payment: null }
}

export const useSupplierPaymentMutations = () => {
  const refetchQueries = ['supplierPayments', 'supplierPayables', 'supplierInvoices', 'supplierInvoiceSummary']
  const [pay, payState] = useMutation(PAY_SUPPLIER, { refetchQueries })
  const [apply, applyState] = useMutation(APPLY_SUPPLIER_ADVANCE, { refetchQueries })
  const [voidPayment, voidState] = useMutation(VOID_SUPPLIER_PAYMENT, { refetchQueries })
  return {
    paySupplier: async (idempotencyKey: string, input: SupplierPaymentInput) => settlePayment(await pay({ variables: { idempotencyKey, input: {
      thirdPartyId: input.thirdPartyId, method: input.method, amount: input.amount, sessionId: input.sessionId ?? null, reference: input.reference ?? null,
      applications: (input.applications ?? []).map(item => ({ invoiceId: item.invoiceId, amount: item.amount })),
      ...(input.method === 'MIXED' ? { cashAmount: input.cashAmount, bankReference: input.bankReference ?? null } : {}),
      ...(input.advance ? { advance: { amount: input.advance.amount, reason: input.advance.reason } } : {})
    } } }), 'paySupplier'),
    applySupplierAdvance: async (paymentId: string, applications: Array<{ invoiceId: string, amount: string }>, idempotencyKey?: string) =>
      settlePayment(await apply({ variables: { paymentId, applications, idempotencyKey } }), 'applySupplierAdvance'),
    /**
     * `returnSessionId`: caja abierta de quien anula cuando la del pago ya se cerró. `advanceBatch`: deshace solo ese anticipo aplicado.
     * @param id Pago que se anula.
     * @param reason Motivo de la anulación.
     * @param options Opciones de la anulación.
     * @param options.returnSessionId Caja abierta de quien anula.
     * @param options.advanceBatch Anticipo aplicado que se deshace.
     * @returns Resultado de la anulación.
     */
    voidSupplierPayment: async (id: string, reason: string, options: { returnSessionId?: string | null, advanceBatch?: string | null } = {}) =>
      settlePayment(await voidPayment({ variables: { id, reason, returnSessionId: options.returnSessionId ?? null, advanceBatch: options.advanceBatch ?? null } }), 'voidSupplierPayment'),
    saving: payState.loading || applyState.loading || voidState.loading
  }
}
