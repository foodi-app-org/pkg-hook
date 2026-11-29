import { gql } from '@apollo/client'

/** Financial state of a sale (StoreOrders.settlement). Amounts are centavos as strings. */
export const SALE_SETTLEMENT_FIELDS = gql`
  fragment SaleSettlementFields on SaleSettlement {
    state
    refundPending
    originalMinor
    confirmedRefundMinor
    pendingRefundMinor
    netMinor
    returnedUnits
    lastRefundAt
  }
`

export const GET_SALES_INDICATORS = gql`
  query GetSalesIndicators($filter: DashboardFilterInput, $asOf: SalesIndicatorsAsOf) {
    getSalesIndicators(filter: $filter, asOf: $asOf) {
      startAt endAt timezone cutoff asOf
      grossSalesAmountMinor netSalesAmountMinor refundAmountMinor refundCount
      grossSalesCount effectiveSalesCount cancelledSalesCount partiallyRefundedSalesCount fullyRefundedSalesCount
      effectiveNetAmountMinor averageTicketMinor totalCollectedMinor totalRefundedMinor pendingRefundAmountMinor
      issues
    }
  }
`

export const GET_FINANCIAL_ACTIVITY = gql`
  query GetFinancialActivity($limit: Int, $saleReference: String) {
    getFinancialActivity(limit: $limit, saleReference: $saleReference) {
      id kind scope cancellation saleReference amountMinor methodKind methodName occurredAt actorId actorName reason
    }
  }
`
