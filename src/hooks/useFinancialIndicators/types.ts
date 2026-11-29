export type SaleSettlementState = 'UNPAID' | 'CANCELLED' | 'PAID' | 'PARTIALLY_REFUNDED' | 'FULLY_REFUNDED'

export interface SaleSettlement {
  state: SaleSettlementState
  refundPending: boolean
  originalMinor: string
  confirmedRefundMinor: string
  pendingRefundMinor: string
  netMinor: string
  returnedUnits: number
  lastRefundAt: string | null
}

export interface SalesIndicators {
  startAt: string
  endAt: string
  timezone: string
  cutoff: string
  asOf: 'PERIOD_CLOSE' | 'NOW'
  grossSalesAmountMinor: string
  netSalesAmountMinor: string
  refundAmountMinor: string
  refundCount: number
  grossSalesCount: number
  effectiveSalesCount: number
  cancelledSalesCount: number
  partiallyRefundedSalesCount: number
  fullyRefundedSalesCount: number
  effectiveNetAmountMinor: string
  averageTicketMinor: string
  totalCollectedMinor: string
  totalRefundedMinor: string
  pendingRefundAmountMinor: string
  issues: string[]
}

export type FinancialActivityKind = 'REFUND_PENDING' | 'REFUND_COMPLETED' | 'REFUND_REJECTED' | 'ORDER_CANCELLED_UNPAID'

export interface FinancialActivityItem {
  id: string
  kind: FinancialActivityKind
  scope: 'TOTAL' | 'PARTIAL' | null
  cancellation: boolean
  saleReference: string
  amountMinor: string
  methodKind: string | null
  methodName: string | null
  occurredAt: string
  actorId: string
  actorName: string | null
  reason: string
}
