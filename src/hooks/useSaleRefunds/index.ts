'use client'
import { gql, useApolloClient, useMutation, useQuery } from '@apollo/client'

import { refreshFinancialViews } from '../useFinancialIndicators/refresh'

import { runRefundOperation } from './errors'

import type { ApolloClient } from '@apollo/client'

export * from './errors'
export * from './useRefundCashOptions'

export type RefundScope = 'FULL_REMAINING' | 'SELECTED'
export type RefundDisposition = 'RESTOCK' | 'DAMAGED' | 'NO_STOCK'
export type RefundStatus = 'PENDING_EXTERNAL' | 'COMPLETED' | 'CANCELLED'
export interface RefundLineInput { shoppingCartId: string; quantity: number; disposition: RefundDisposition }
export interface RequestRefundInput {
  saleReference: string
  scope: RefundScope
  defaultDisposition?: RefundDisposition | null
  items?: RefundLineInput[] | null
  cashSessionId?: string | null
  reason: string
  idempotencyKey: string
  /** Efectivo cotizado que vio el cajero (quoteCash); el servidor rechaza si cambió. */
  expectedCashMinor?: string | null
}
export interface ConfirmExternalRefundInput { refundId: string; /** Opcional: null si no hay comprobante. */ externalReference?: string | null; externallyVerified: true; idempotencyKey: string }
export interface CancelRefundInput { refundId: string; reason: string; idempotencyKey: string }
export type RefundLineBlockReason = 'NO_REMAINING' | 'PENDING_REFUND'
/** Why returning the line to inventory (RESTOCK) would fail. It does not block the refund. */
export type RefundRestockBlockReason = 'STOCK_MISSING' | 'STOCK_UNMANAGED'
export interface RefundPreviewLine {
  shoppingCartId: string; productName: string; soldQuantity: number
  alreadyReservedQuantity: number; remainingQuantity: number; allocatedMinor: string
  /** Confirmed returns. */
  returnedQuantity: number
  /** Reserved by refunds still PENDING_EXTERNAL. */
  pendingQuantity: number
  blockedReason: RefundLineBlockReason | null
  /** Amount (minor units) still refundable for the remaining units; `allocatedMinor` is the original base. */
  remainingMinor: string
  restockBlockedReason: RefundRestockBlockReason | null
}
/** Base e impuesto de un importe devuelto, por código y tarifa; vacío en ventas sin snapshot fiscal. */
export interface RefundTaxPortion { taxCode: string; rate: string; baseMinor: string; taxMinor: string }
export interface RefundPreview {
  /** Impuesto contenido en lo que aún se puede devolver, por tarifa. */
  remainingTaxes?: RefundTaxPortion[]

  saleReference: string; saleId: string; paymentKind: string
  /** Medios del cobro original: más de uno en una venta mixta. */
  paymentKinds?: string[]
  merchandiseNetMinor: string; refundableMerchandiseMinor: string; lines: RefundPreviewLine[]
  /** Amount (minor units) still refundable now; `refundableMerchandiseMinor` is the original base. */
  remainingRefundableMinor: string
  /** PENDING_EXTERNAL refund that blocks any new request for the whole sale (REFUND_PENDING_EXISTS); null if none. */
  pendingRefundId: string | null
}
/** Parte de una devolución por cada medio del cobro original. Vacío si la venta se pagó con uno solo. */
export interface SaleRefundLeg { paymentKind: string; amountMinor: string }
/**
 * Lo que vuelve por medios electrónicos: es lo que hay que comprobar con el proveedor.
 * @param refund Devolución.
 * @returns Importe en unidades menores; el total si la venta se pagó con un solo medio.
 */
export const electronicRefundMinor = (refund: Pick<SaleRefundView, 'amountMinor' | 'legs'>): string =>
  refund.legs?.length ? refund.legs.filter(leg => leg.paymentKind !== 'CASH').reduce((sum, leg) => sum + BigInt(leg.amountMinor), BigInt(0)).toString() : refund.amountMinor
export interface SaleRefundView {
  legs?: SaleRefundLeg[]
  id: string; saleId: string; saleReference: string; originalPaymentId: string
  cashSessionId: string | null; status: RefundStatus; scope: RefundScope
  amountMinor: string; reason: string; requestedBy: string; requestedAt: string
  /** Solo el nombre (sin correo ni teléfono); null si no está registrado. */
  requestedByName?: string | null; confirmedByName?: string | null
  /** Ficha del empleado (eId) para abrir su perfil; null para el dueño sin ficha. */
  requestedByEmployeeId?: string | null; confirmedByEmployeeId?: string | null
  confirmedBy: string | null; confirmedAt: string | null; paymentId: string | null
  externalReference: string | null; cancelReason: string | null; cancelledBy: string | null
  cancelledAt: string | null
  /** `tax*`: reparto fiscal de la línea devuelta (null en ventas sin desglose fiscal). */
  items: { id: string; shoppingCartId: string; quantity: number; amountMinor: string; disposition: RefundDisposition; taxCode?: string | null; taxRate?: string | null; taxBaseMinor?: string | null; taxAmountMinor?: string | null }[]
}

export const REFUND_FIELDS = gql`
  fragment RefundFields on SaleRefundView {
    id saleId saleReference originalPaymentId cashSessionId status scope amountMinor reason
    requestedBy requestedByName requestedByEmployeeId requestedAt confirmedBy confirmedByName confirmedByEmployeeId confirmedAt paymentId externalReference
    cancelReason cancelledBy cancelledAt
    legs { paymentKind amountMinor }
    items { id shoppingCartId quantity amountMinor disposition taxCode taxRate taxBaseMinor taxAmountMinor }
  }
`
export const GET_REFUND_PREVIEW = gql`
  query GetSaleRefundPreview($saleReference: String!) {
    getSaleRefundPreview(saleReference: $saleReference) {
      saleReference saleId paymentKind paymentKinds merchandiseNetMinor refundableMerchandiseMinor remainingRefundableMinor pendingRefundId
      remainingTaxes { taxCode rate baseMinor taxMinor }
      lines {
        shoppingCartId productName soldQuantity alreadyReservedQuantity remainingQuantity allocatedMinor
        returnedQuantity pendingQuantity blockedReason remainingMinor restockBlockedReason
      }
    }
  }
`
/** Efectivo exacto que entregaría la devolución (misma lógica que requestSaleRefund). */
export interface RefundCashQuote { amountMinor: string; cashMinor: string; roundingMinor: string; /** Parte que vuelve por medios electrónicos; '0' si todo es efectivo. */ electronicMinor?: string; representable: boolean; taxes?: RefundTaxPortion[] }
/** Lo que devolvería una selección en cualquier medio de pago: importe comercial y su base/impuesto. */
export interface RefundQuote { amountMinor: string; taxes: RefundTaxPortion[] }
export type RefundQuoteInput = Pick<RequestRefundInput, 'saleReference' | 'scope' | 'defaultDisposition' | 'items'>
export const QUOTE_SALE_REFUND = gql`
  query QuoteSaleRefund($input: SaleRefundQuoteInput!) {
    quoteSaleRefund(input: $input) { amountMinor taxes { taxCode rate baseMinor taxMinor } }
  }
`
export type RefundCashQuoteInput = Pick<RequestRefundInput, 'saleReference' | 'scope' | 'defaultDisposition' | 'items'> & { cashSessionId: string }
export const QUOTE_SALE_REFUND_CASH = gql`
  query QuoteSaleRefundCash($input: SaleRefundCashQuoteInput!) {
    quoteSaleRefundCash(input: $input) { amountMinor cashMinor roundingMinor electronicMinor representable taxes { taxCode rate baseMinor taxMinor } }
  }
`
export type RefundCashIneligibleReason = 'NOT_OWNER' | 'NOT_OPEN' | 'INSUFFICIENT' | 'NOT_REPRESENTABLE'
/** An open cash session and whether it can pay this refund. Amounts are minor units. */
export interface RefundCashOption {
  sessionId: string; registerId: string; registerName: string | null
  eligible: boolean; reason: RefundCashIneligibleReason | null; cashMinor: string
  sufficient: boolean | null; expectedBalanceMinor: string | null; balanceAfterMinor: string | null
}
export type RefundCashOptionsInput = Pick<RequestRefundInput, 'saleReference' | 'scope' | 'defaultDisposition' | 'items'>
export const GET_REFUND_CASH_OPTIONS = gql`
  query GetRefundCashOptions(
    $saleReference: String!, $scope: SaleRefundScope!, $items: [SaleRefundLineInput!], $defaultDisposition: SaleRefundDisposition
  ) {
    getRefundCashOptions(saleReference: $saleReference, scope: $scope, items: $items, defaultDisposition: $defaultDisposition) {
      sessionId registerId registerName eligible reason cashMinor sufficient expectedBalanceMinor balanceAfterMinor
    }
  }
`
export const GET_SALE_REFUNDS = gql`
  query GetSaleRefunds($saleReference: String!) {
    getSaleRefunds(saleReference: $saleReference) { ...RefundFields }
  }
  ${REFUND_FIELDS}
`
/** R-01: devoluciones externas pendientes del comercio (la más antigua primero). No vencen ni se confirman solas. */
export const GET_PENDING_SALE_REFUNDS = gql`
  query GetPendingSaleRefunds($limit: Int) {
    getPendingSaleRefunds(limit: $limit) { id saleId saleReference amountMinor reason requestedBy requestedAt ageDays }
  }
`
export const GET_SALE_REFUND_BY_KEY = gql`
  query GetSaleRefundByKey($idempotencyKey: String!, $saleReference: String!) {
    getSaleRefundByKey(idempotencyKey: $idempotencyKey, saleReference: $saleReference) { ...RefundFields }
  }
  ${REFUND_FIELDS}
`
export const REQUEST_SALE_REFUND = gql`
  mutation RequestSaleRefund($input: RequestSaleRefundInput!) {
    requestSaleRefund(input: $input) { ...RefundFields }
  }
  ${REFUND_FIELDS}
`
export const CONFIRM_EXTERNAL_SALE_REFUND = gql`
  mutation ConfirmExternalSaleRefund($input: ConfirmExternalSaleRefundInput!) {
    confirmExternalSaleRefund(input: $input) { ...RefundFields }
  }
  ${REFUND_FIELDS}
`
export const CANCEL_SALE_REFUND = gql`
  mutation CancelSaleRefund($input: CancelSaleRefundInput!) {
    cancelSaleRefund(input: $input) { ...RefundFields }
  }
  ${REFUND_FIELDS}
`

/**
 * Views that change with a committed refund and are outside the financial set: refund
 * accounting, cash, payment evidence, other refund/cancellation readers of the same sale
 * (e.g. the instance inside useSaleRefundLines) and order views. Many read without cache,
 * so only a refetch updates them; only the active ones are refetched.
 */
export const REFUND_SIDE_QUERY_NAMES = [
  'GetSaleRefundAccounting',
  'GetSaleRefundPreview',
  'GetSaleRefunds',
  'SalePaymentEvidence',
  'GetRefundSettlementLedger',
  'GetSaleRefundKardexAudit',
  'GetSaleCancellation',
  'GetSaleCancellationFollowUps',
  'GetSaleCancellationLedger',
  'GetOrderAdministrative',
  'GetOrderBoardColumns',
  'GetOrderBoardHistory',
  'GetRealtimeOrder',
  'GetDashboardRecentOrders',
  'CashManagementContext',
  'CashRegisters',
  'CurrentCashSession',
  'CashSessions',
  'CashSession',
  'CashMovements',
  'CashReconciliation'
] as const

/**
 * Refetches the active refund-accounting and cash queries. Never throws.
 * @param client - Apollo client.
 * @returns Resolves when the refetch ends.
 */
export async function refreshRefundSideViews (client: Pick<ApolloClient<object>, 'getObservableQueries' | 'refetchQueries'>): Promise<void> {
  try {
    const active = new Set<string>()
    client.getObservableQueries('active').forEach(query => { if (query.queryName) active.add(query.queryName) })
    const include = REFUND_SIDE_QUERY_NAMES.filter(name => active.has(name))
    if (include.length > 0) await client.refetchQueries({ include })
  } catch (error) {
    console.warn('[refunds] refresh of accounting/cash views failed; data stays as last read', error)
  }
}

/**
 * No optimistic financial mutation: UI waits for backend confirmation.
 *
 * Retry contract of `request`, `confirmExternal` and `cancel`: every error carries a
 * `refundFailure` marker (see `getRefundFailure`). When `refundFailure.verifyByKey` is true
 * (network failure, timeout, unknown code, REFUND_RETRYABLE) the outcome is unknown: the
 * hook has already refreshed preview and history; call `findRefundByKey` with the same key
 * and, only if nothing was recorded, retry with the SAME idempotency key. Never generate a
 * new key for an uncertain attempt.
 * @param saleReference - Sale reference (pCodeRef).
 * @param enabled - Whether preview and history are loaded.
 * @returns Preview, history, state and refund operations.
 */
export interface PendingSaleRefund {
  id: string
  saleId: string
  saleReference: string
  /** Centésimas de peso, como texto (sin pérdida de precisión). */
  amountMinor: string
  reason: string
  requestedBy: string
  requestedAt: string
  /** Días completos desde la solicitud. */
  ageDays: number
}

/**
 * Devoluciones externas pendientes de confirmar del comercio (R-01). Se relee con cada señal financiera
 * (GetPendingSaleRefunds está en FINANCIAL_QUERY_NAMES), así otra pestaña o sesión ve la confirmación.
 * @param limit - Máximo de filas (el servidor limita a 500).
 * @param enabled - Omite la consulta cuando es false (p. ej. sin permiso).
 * @returns Pendientes, estado de carga, error y relectura.
 */
export function usePendingSaleRefunds (limit = 50, enabled = true) {
  const { data, loading, error, refetch } = useQuery<{ getPendingSaleRefunds: PendingSaleRefund[] }>(GET_PENDING_SALE_REFUNDS, {
    variables: { limit }, skip: !enabled, fetchPolicy: 'cache-and-network', nextFetchPolicy: 'cache-first'
  })
  return { pending: data?.getPendingSaleRefunds ?? [], loading, error, refetch }
}

/**
 * Un rechazo debe lanzar con su código y su motivo. El cliente de la aplicación usa `errorPolicy: 'all'`, que lo entrega
 * resuelto y sin datos: parecería un resultado incierto o, al verificar por llave, una devolución que no existe.
 */
const rejecting = { errorPolicy: 'none' as const }

/**
 * Devoluciones de una venta: vista previa, historial y acciones.
 * @param saleReference Referencia de la venta.
 * @param enabled Activa las consultas.
 * @returns Datos, estado y acciones.
 */
export function useSaleRefunds(saleReference: string, enabled = true) {
  const sale = saleReference.trim()
  const isActive = enabled && sale.length > 0
  const preview = useQuery<{getSaleRefundPreview: RefundPreview}>(GET_REFUND_PREVIEW, {
    variables: { saleReference: sale }, skip: !isActive, fetchPolicy: 'network-only', errorPolicy: 'none'
  })
  const history = useQuery<{getSaleRefunds: SaleRefundView[]}>(GET_SALE_REFUNDS, {
    variables: { saleReference: sale }, skip: !isActive, fetchPolicy: 'network-only', errorPolicy: 'none'
  })
  const [request, requestState] = useMutation<{requestSaleRefund:SaleRefundView}, {input:RequestRefundInput}>(REQUEST_SALE_REFUND, rejecting)
  const [confirm, confirmState] = useMutation<{confirmExternalSaleRefund:SaleRefundView},{input:ConfirmExternalRefundInput}>(CONFIRM_EXTERNAL_SALE_REFUND, rejecting)
  const [cancel, cancelState] = useMutation<{cancelSaleRefund:SaleRefundView},{input:CancelRefundInput}>(CANCEL_SALE_REFUND, rejecting)
  const client = useApolloClient()
  // Also refreshes indicators, order settlement and activity: they changed with the refund.
  const refresh = async () => {
    if (!isActive) return
    await Promise.all([preview.refetch(),history.refetch(),refreshFinancialViews(client)])
  }
  const refreshAfterCommit = async () => {
    await Promise.all([refresh(), refreshRefundSideViews(client)])
  }
  return {
    preview: preview.data?.getSaleRefundPreview ?? null,
    refunds: history.data?.getSaleRefunds ?? [],
    loading: preview.loading || history.loading,
    busy: requestState.loading || confirmState.loading || cancelState.loading,
    error: preview.error ?? history.error,
    refresh,
    quote: async (input: RefundQuoteInput): Promise<RefundQuote> => {
      const response = await client.query<{ quoteSaleRefund: RefundQuote }, { input: RefundQuoteInput }>({
        query: QUOTE_SALE_REFUND, variables: { input }, fetchPolicy: 'no-cache', ...rejecting
      })
      if (!response.data?.quoteSaleRefund) throw new Error('No se pudo calcular la devolución')
      return response.data.quoteSaleRefund
    },
    /**
     * Cotiza sin registrar nada; siempre desde el servidor (nunca caché).
     * @param input - Venta, alcance, líneas y caja.
     * @returns Efectivo exacto a entregar.
     */
    quoteCash: async (input: RefundCashQuoteInput): Promise<RefundCashQuote> => {
      const response = await client.query<{ quoteSaleRefundCash: RefundCashQuote }, { input: RefundCashQuoteInput }>({
        query: QUOTE_SALE_REFUND_CASH, variables: { input }, fetchPolicy: 'no-cache', ...rejecting
      })
      if (!response.data?.quoteSaleRefundCash) throw new Error('No se pudo calcular el efectivo a entregar')
      return response.data.quoteSaleRefundCash
    },
    /**
     * Cajas abiertas y si pueden pagar esta devolución; siempre desde el servidor.
     * @param input - Mismo alcance que `quoteCash`; `cashSessionId` se ignora.
     * @returns Una opción por caja abierta, con su elegibilidad.
     */
    cashOptions: async (input: RefundCashOptionsInput): Promise<RefundCashOption[]> => {
      const { saleReference: reference, scope, items, defaultDisposition } = input
      const response = await client.query<{ getRefundCashOptions: RefundCashOption[] }, RefundCashOptionsInput>({
        query: GET_REFUND_CASH_OPTIONS, variables: { saleReference: reference, scope, items, defaultDisposition }, fetchPolicy: 'network-only', ...rejecting
      })
      if (!response.data?.getRefundCashOptions) throw new Error('No se pudieron consultar las cajas disponibles')
      return response.data.getRefundCashOptions
    },
    /**
     * Verifica un intento incierto por su llave de idempotencia (sin caché).
     * @param idempotencyKey - Llave enviada en el intento.
     * @param saleReference - Venta del intento: el servidor espera al request en curso de esa venta antes de responder.
     * @returns La devolución registrada con esa llave en esa venta, o null si no quedó registrada.
     */
    findRefundByKey: async (idempotencyKey: string, saleReference: string): Promise<SaleRefundView | null> => {
      const response = await client.query<{ getSaleRefundByKey: SaleRefundView | null }, { idempotencyKey: string; saleReference: string }>({
        query: GET_SALE_REFUND_BY_KEY, variables: { idempotencyKey, saleReference }, fetchPolicy: 'network-only', ...rejecting
      })
      if (response.data === undefined || response.data === null) throw new Error('No se pudo verificar la devolución')
      return response.data.getSaleRefundByKey ?? null
    },
    request: async (input: RequestRefundInput) => runRefundOperation('request', input.idempotencyKey, async () => {
      const response = await request({ variables: { input } })
      if (!response.data?.requestSaleRefund) throw new Error('Resultado de devolución no verificable')
      // Post-commit refetch failure must never be reported as a failed financial mutation.
      void refreshAfterCommit().catch(error => console.warn('[refunds] refresh failed after successful request', error))
      return response.data.requestSaleRefund
    }, refresh),
    confirmExternal: async (input: ConfirmExternalRefundInput) => runRefundOperation('confirmExternal', input.idempotencyKey, async () => {
      const response = await confirm({ variables: { input } })
      if (!response.data?.confirmExternalSaleRefund) throw new Error('Confirmación no verificable')
      void refreshAfterCommit().catch(error => console.warn('[refunds] refresh failed after successful confirmation', error))
      return response.data.confirmExternalSaleRefund
    }, refresh),
    cancel: async (input: CancelRefundInput) => runRefundOperation('cancel', input.idempotencyKey, async () => {
      const response = await cancel({ variables: { input } })
      if (!response.data?.cancelSaleRefund) throw new Error('Cancelación no verificable')
      void refreshAfterCommit().catch(error => console.warn('[refunds] refresh failed after successful cancellation', error))
      return response.data.cancelSaleRefund
    }, refresh)
  }
}

export interface RefundAccountingLine {
  shoppingCartId:string; soldProductId:string; catalogProductId:string; productName:string
  soldQuantity:number; returnedQuantity:number; reservedQuantity:number; remainingQuantity:number
}
export interface RefundAccounting {
  saleId:string; saleReference:string; originalGrossMinor:string|null
  originalMerchandiseMinor:string; confirmedRefundMinor:string; pendingRefundMinor:string
  cancelledRefundMinor:string; effectiveMerchandiseMinor:string
  /** Base e impuesto de lo ya devuelto (confirmado), por tarifa. */
  confirmedTaxes?:RefundTaxPortion[]
  confirmedRefundCount:number; pendingRefundCount:number; cancelledRefundCount:number
  verified:boolean; issues:string[]; stockIssues:string[]; kardexVerified:boolean;
  kardexAudits:{refundId:string;verified:boolean;issues:string[]}[]; lines:RefundAccountingLine[]
}
export const GET_SALE_REFUND_ACCOUNTING = gql`
  query GetSaleRefundAccounting($saleReference: String!) {
    getSaleRefundAccounting(saleReference:$saleReference) {
      saleId saleReference originalGrossMinor originalMerchandiseMinor confirmedRefundMinor
      pendingRefundMinor cancelledRefundMinor effectiveMerchandiseMinor
      confirmedTaxes { taxCode rate baseMinor taxMinor }
      confirmedRefundCount pendingRefundCount cancelledRefundCount verified issues stockIssues kardexVerified
      kardexAudits { refundId verified issues }
      lines { shoppingCartId soldProductId catalogProductId productName soldQuantity returnedQuantity reservedQuantity remainingQuantity }
    }
  }
`
/**
 * Refund accounting of a sale (amounts, counts and stock/kardex verification), always from the network.
 * @param saleReference - Sale reference; blank skips the query.
 * @param enabled - False skips the query.
 * @returns Apollo query result with `getSaleRefundAccounting`.
 */
export function useSaleRefundAccounting(saleReference:string, enabled=true) {
  return useQuery<{getSaleRefundAccounting: RefundAccounting}>(GET_SALE_REFUND_ACCOUNTING,{
    variables:{saleReference:saleReference.trim()},skip:!enabled||!saleReference.trim(),
    fetchPolicy:'network-only',errorPolicy:'none'
  })
}

export interface RefundSettlementRow {
  refundId:string; saleId:string; saleReference:string; requestedAt:string; confirmedAt:string
  amountMinor:string; paymentKind:string; paymentId:string|null
  accountingVerified:boolean; providerVerified:boolean; issues:string[]
}
export interface RefundSettlementLedger {
  from:string; to:string; timezone:string; currency:string
  summary:{confirmedVerifiedMinor:string;excludedUnverifiedMinor:string;confirmedCount:number;unverifiedCount:number}
  rows:RefundSettlementRow[]
}
export const GET_REFUND_SETTLEMENT_LEDGER = gql`
  query GetRefundSettlementLedger($from:String!,$to:String!) {
    getRefundSettlementLedger(from:$from,to:$to){
      from to timezone currency
      summary { confirmedVerifiedMinor excludedUnverifiedMinor confirmedCount unverifiedCount }
      rows { refundId saleId saleReference requestedAt confirmedAt amountMinor paymentKind paymentId accountingVerified providerVerified issues }
    }
  }
`
/**
 * Settlement ledger of confirmed refunds between two store-local dates, always from the network.
 * @param from - Start date (inclusive); blank skips the query.
 * @param to - End date (inclusive); blank skips the query.
 * @param enabled - False skips the query.
 * @returns Apollo query result with `getRefundSettlementLedger`.
 */
export function useRefundSettlementLedger(from:string,to:string,enabled=true){
  return useQuery<{getRefundSettlementLedger:RefundSettlementLedger}>(GET_REFUND_SETTLEMENT_LEDGER,{
    variables:{from,to},skip:!enabled||!from||!to,fetchPolicy:'network-only',errorPolicy:'none'
  })
}
export const GET_SALE_REFUND_KARDEX_AUDIT = gql`
  query GetSaleRefundKardexAudit($refundId: ID!) {
    getSaleRefundKardexAudit(refundId:$refundId) {
      refundId verified issues expected { key delta } actual { key delta }
    }
  }
`
/**
 * Quantitative kardex audit of one refund (expected vs. recorded stock movements), always from the network.
 * @param refundId - Refund id; blank skips the query.
 * @param enabled - False skips the query.
 * @returns Apollo query result with `getSaleRefundKardexAudit`.
 */
export function useSaleRefundKardexAudit(refundId:string,enabled=true){
  return useQuery<{getSaleRefundKardexAudit:{refundId:string;verified:boolean;issues:string[];
    expected:{key:string;delta:number}[];actual:{key:string;delta:number}[]}}>(GET_SALE_REFUND_KARDEX_AUDIT,{
      variables:{refundId},skip:!enabled||!refundId,fetchPolicy:'network-only'
    })
}
