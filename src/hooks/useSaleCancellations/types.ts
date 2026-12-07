import type { SendNotificationFn } from 'typesdefs'
import type { SaleRefundView, RefundSettlementLedger } from '../useSaleRefunds'

/** All monetary fields in centésimas COP, represented as decimal strings. */
export type CancellationMinor = string
export type CancellationDisposition = 'RESTOCK' | 'DAMAGED' | 'NO_STOCK'
export type SaleCancellationStatus =
  | 'NOT_CONCLUDED'
  | 'RECONCILIATION_REQUIRED'
  | 'UNSUPPORTED_PAYMENT'
  | 'CHARGES_REQUIRE_MANUAL_RECONCILIATION'
  | 'PENDING_OTHER_REFUND'
  | 'ELIGIBLE'
  | 'PENDING_EXTERNAL'
  | 'FINANCIALLY_CANCELLED'
  | 'ALREADY_REFUNDED'
  | 'PENDING_WITHDRAWN'
  | 'ORDER_REJECTED'

export type CancellationOperationPhase =
  | 'PREPARED'
  | 'PENDING_EXTERNAL'
  | 'RECORDED_CASH'
  | 'OPERATOR_CONFIRMED'
  | 'PROVIDER_VERIFIED'
  | 'ORDER_REJECTED'
  | 'NEEDS_REVIEW'
  | 'WITHDRAWN'
  | 'RECOVERY_REQUIRED'

export interface SaleCancellationLine {
  shoppingCartId: string
  soldProductId: string
  catalogProductId: string
  productName: string
  soldQuantity: number
  returnedQuantity: number
  reservedQuantity: number
  remainingQuantity: number
  expectedRestockedQuantity: number
  restockedQuantity: number
  wasRestocked: boolean
  restockVerified: boolean
  currentStock: number | null
  manageStock: boolean | null
  extras: Array<{
    catalogId: string
    name: string
    soldQuantity: number
    expectedRestockedQuantity: number
    restockedQuantity: number
    wasRestocked: boolean
    restockVerified: boolean
    currentStock: number | null
    manageStock: boolean | null
  }>
}
/** Desglose histórico del cobro (servidor). null = desconocido; '0' = cero registrado. */
export interface SaleCancellationCharges {
  paymentKind: string | null
  confirmedCollections: number
  pendingCollections: number
  appliedMinor: CancellationMinor | null
  settledMinor: CancellationMinor | null
  roundingMinor: CancellationMinor | null
  merchandiseMinor: CancellationMinor | null
  tipMinor: CancellationMinor | null
  deliveryMinor: CancellationMinor | null
  /** Modalidad de domicilio de la venta; null sin snapshot. */
  deliveryMode?: string | null
  /** Domicilio que el cliente pagó directo al proveedor (fuera del cobro). */
  externalDeliveryMinor?: CancellationMinor | null
  /** Parte del domicilio cobrado que pertenece a un proveedor. */
  thirdPartyDeliveryMinor?: CancellationMinor | null
  unexplainedMinor: CancellationMinor | null
}
export type SaleCancellationBlockerCode =
  | 'CANCELLATION_UNEXPLAINED_CHARGE'
  | 'CANCELLATION_SETTLEMENT_MISMATCH'
export interface SaleCancellationBlocker {
  code: SaleCancellationBlockerCode
  amountMinor: CancellationMinor | null
}
export interface SaleCancellationView {
  /** Impuesto contenido en lo que aún se puede devolver, por tarifa. */
  remainingTaxes?: Array<{ taxCode: string; rate: string; baseMinor: string; taxMinor: string }> | null
  /** Impuesto de las devoluciones ya confirmadas, por tarifa. */
  confirmedTaxes?: Array<{ taxCode: string; rate: string; baseMinor: string; taxMinor: string }> | null
  operationId: string | null
  operationPhase: CancellationOperationPhase | null
  fiscalStatus: CancellationFiscalStatus | null
  fiscalDocumentReference: string | null
  fiscalIssuedAt: string | null
  providerReference: string | null
  providerAmountMinor: string | null
  providerSettledAt: string | null
  providerVerifiedAt: string | null
  saleId: string
  saleReference: string
  historicalState: number
  cancellationStatus: SaleCancellationStatus
  commercialStatus: string
  canRequest: boolean
  paymentKind: string | null
  originalMerchandiseMinor: CancellationMinor | null
  originalCollectedMinor: CancellationMinor | null
  excludedChargesMinor: CancellationMinor | null
  confirmedRefundMinor: CancellationMinor | null
  pendingRefundMinor: CancellationMinor | null
  effectiveMerchandiseMinor: CancellationMinor | null
  verified: boolean
  kardexVerified: boolean
  cashVerified: boolean
  /** false does NOT mean the bank reversed payment; provider verification is not implemented. */
  providerVerified: boolean | null
  issues: string[]
  /** Desglose del cobro aunque la venta no sea cancelable; null solo si no se pudo leer. */
  charges: SaleCancellationCharges | null
  /** Motivos concretos con importe (estado CHARGES_REQUIRE_MANUAL_RECONCILIATION). */
  blockers: SaleCancellationBlocker[]
  latestCancellationRefund: SaleRefundView | null
  lines: SaleCancellationLine[]
}

export interface SaleCancellationLineDispositionInput {
  shoppingCartId: string
  disposition: CancellationDisposition
}
export interface RequestFullSaleCancellationInput {
  saleReference: string
  reason: string
  idempotencyKey: string
  disposition: CancellationDisposition
  lineDispositions?: SaleCancellationLineDispositionInput[] | null
  /** Efectivo cotizado que vio el cajero (quoteSaleRefundCash). */
  expectedCashMinor?: string | null
  cashSessionId?: string | null
  /** Propina + domicilio que el operador confirmó que no se devuelven (= excludedChargesMinor). Obligatorio si existen. */
  retainedChargesMinor?: string | null
}
export interface ConfirmExternalSaleCancellationInput {
  refundId: string
  /** Comprobante del proveedor; opcional (null si la transferencia o el datáfono no lo entrega). */
  externalReference?: string | null
  /** Explicit operator attestation, NOT provider verification. */
  externallyVerified: true
  idempotencyKey: string
}
export interface WithdrawPendingSaleCancellationInput {
  refundId: string
  reason: string
  idempotencyKey: string
}
/** Supervisor action for a paid cancellation stuck before its refund was linked (C-01). */
export interface RecoverStuckSaleCancellationInput {
  operationId: string
  reason: string
}
export type SaleCancellationRecoveryOutcome = 'LINKED' | 'DISCARDED'
export interface SaleCancellationRecoveryResult {
  outcome: SaleCancellationRecoveryOutcome
  cancellation: SaleCancellationView
}
export interface CancelUnpaidOrderInput {
  saleReference: string
  reason: string
  idempotencyKey: string
}
export interface RequestCancellationManualReviewInput extends CancelUnpaidOrderInput {
  details: string
}
/** NOT_EVALUATED (abierta), NOT_REQUIRED (sin dinero movido), CREDIT_NOTE_PENDING, CREDIT_NOTE_ISSUED. */
export type CancellationFiscalStatus = 'NOT_EVALUATED' | 'NOT_REQUIRED' | 'CREDIT_NOTE_PENDING' | 'CREDIT_NOTE_ISSUED'
export interface VerifyCancellationProviderSettlementInput {
  operationId: string
  providerReference: string
  /** Unidades mínimas; debe ser exactamente el importe de la devolución. */
  settledAmountMinor: string
  /** ISO 8601, no futura. */
  settledAt: string
}
export interface RegisterCancellationCreditNoteInput {
  operationId: string
  documentReference: string
  issuedAt: string
}
export type CancellationNextAction = 'VERIFY_PROVIDER' | 'ISSUE_CREDIT_NOTE' | 'CONFIRM_EXTERNAL' | 'RECOVER' | 'MANUAL_REVIEW'
export interface SaleCancellationFollowUp {
  operationId: string
  saleReference: string
  kind: string
  phase: CancellationOperationPhase
  fiscalStatus: CancellationFiscalStatus
  providerVerified: boolean
  refundId: string | null
  requestedAt: string
  updatedAt: string
  nextAction: CancellationNextAction
}
export type SaleCancellationAction =
  | 'requestFull'
  | 'verifyProvider'
  | 'registerCreditNote'
  | 'confirmExternal'
  | 'withdrawPending'
  | 'cancelUnpaid'
  | 'requestManualReview'
  | 'recoverStuck'
export type CancellationNotification = SendNotificationFn
export type SaleCancellationLedger = RefundSettlementLedger

export interface UseSaleCancellationOptions {
  enabled?: boolean
  sendNotification?: CancellationNotification
  /** Names of additional ACTIVE Apollo operations to refresh, if needed. */
  extraRefetchQueries?: string[]
  /** Called after an actual GraphQL result is received; callback failure is non-financial. */
  onResolved?: (view: SaleCancellationView, action: SaleCancellationAction) => void
}

export interface UseSaleCancellationLedgerOptions {
  enabled?: boolean
  sendNotification?: CancellationNotification
}

/** Small field projection optionally selected by useGetSale's legacy query. */
export interface SaleCancellationOrderProjection {
  operationId: string | null
  operationPhase: CancellationOperationPhase | null
  fiscalStatus: string | null
  cancellationStatus: SaleCancellationStatus
  commercialStatus: string
  canRequest: boolean
  paymentKind: string | null
  confirmedRefundMinor: string | null
  pendingRefundMinor: string | null
  effectiveMerchandiseMinor: string | null
  verified: boolean
  kardexVerified: boolean
  cashVerified: boolean
  providerVerified: boolean | null
  issues: string[]
  latestCancellationRefund: { id: string; status: string; amountMinor: string; paymentId: string | null } | null
}
