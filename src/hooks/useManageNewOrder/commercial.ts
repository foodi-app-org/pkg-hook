import { formatMinor } from 'exact-cart-totals'

import { recordedAmount as amount, isInboxBreakdownVerified, mapInboxFinancials } from './financial'
import { mapProductLines, type SaleProductLine, type SoldCartSnapshot } from './productLine'

import type { InboxFinancialDetail, InboxFinancialSource } from './financial'

const CORRECTED_BOARD_COLUMN = 'CORRECTED'

export interface InboxSummary {
  currency?: string
  total?: string | null
  discount?: string | null
  taxIncluded?: string | null
  taxAdded?: string | null
  productCount?: number | null
  units?: number | null
  client?: string | null
  orderType?: string | null
  table?: string | null
  paymentState?: string | null
  /** A correction replaced this sale: its full refund is internal, not a customer refund. */
  corrected?: boolean
  refundPending?: boolean
  refundStatus?: string | null
  confirmedRefund?: string | null
  pendingRefund?: string | null
  cancelledRefund?: string | null
  returnedUnits?: number | null
  refundVerified?: boolean | null
  cancelledRefundCount?: number | null
}

export interface InboxSaleSnapshot extends InboxFinancialSource {
  idStore?: string
  pCodeRef?: string
  channel?: number
  itemsCount?: number | null
  shoppingCarts?: (SoldCartSnapshot | null)[] | null
  table?: { tableName?: string | null, section?: string | null } | null
  client?: { clientName?: string | null, clientLastName?: string | null } | null
  /** Derived by the backend; 'CORRECTED' marks a version replaced by a correction. */
  boardColumnId?: string | null
  settlement?: { state: string, refundPending: boolean, returnedUnits?: number | null } | null
  refundSummary?: { commercialStatus?: string | null, confirmedRefundMinor?: string | null, pendingRefundMinor?: string | null, cancelledRefundMinor?: string | null, confirmedRefundCount?: number | null, pendingRefundCount?: number | null, cancelledRefundCount?: number | null, verified?: boolean | null } | null

}

export interface InboxCommercialDetail {
  summary: InboxSummary
  financial?: InboxFinancialDetail
  products: SaleProductLine[]
}

/**
 * Converts a persisted integer minor-unit amount to the standard decimal string.
 * @param value - Persisted integer amount in minor units.
 * @returns Canonical decimal string or null when the input is malformed.
 */
function amountFromMinor(value?: string | null): string | null {
  if (value === null || value === undefined || !/^-?\d+$/.test(value)) return null
  try { return amount(formatMinor(BigInt(value))) } catch { return null }
}

/**
 * Validates a historical item count.
 * @param value - Count from the sale snapshot.
 * @returns Integer count or null.
 */
function quantity(value: number | null | undefined): number | null {
  return value !== null && value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : null
}

/**
 * Maps lightweight sale fields to the commercial summary.
 * @param sale - Historical sale response.
 * @returns Summary with missing values preserved.
 */
export function mapInboxSummary(sale: InboxSaleSnapshot): InboxSummary {
  const lines = sale.shoppingCarts?.filter((line): line is SoldCartSnapshot => line !== null && line !== undefined)
  const quantities = lines?.map(line => quantity(line.cantProducts))
  const units = quantities?.every(value => value !== null) === true
    ? quantities.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : sale.itemsCount ?? null
  const table = [sale.table?.section, sale.table?.tableName].filter(Boolean).join(' · ')
  return {
    currency: sale.financials?.currency,
    total: amount(sale.financials?.exact.payableTotal),
    discount: amount(sale.financials?.exact.discountAmount),
    taxIncluded: amount(sale.financials?.tax?.exact?.includedTotal),
    taxAdded: amount(sale.financials?.tax?.exact?.addedTotal),
    productCount: lines?.length ?? null,
    units,
    client: [sale.client?.clientName, sale.client?.clientLastName].filter(Boolean).join(' ').trim() || null,
    orderType: sale.channel === 1 ? 'Venta en local' : sale.channel === 2 ? 'Pedido online' : null,
    table: table || null,
    paymentState: sale.settlement?.state ?? null,
    corrected: sale.boardColumnId === CORRECTED_BOARD_COLUMN,
    refundPending: sale.settlement?.refundPending,
    refundStatus: sale.refundSummary?.commercialStatus ?? null,
    confirmedRefund: amountFromMinor(sale.refundSummary?.confirmedRefundMinor),
    pendingRefund: amountFromMinor(sale.refundSummary?.pendingRefundMinor),
    cancelledRefund: amountFromMinor(sale.refundSummary?.cancelledRefundMinor),
    returnedUnits: sale.settlement?.returnedUnits ?? null,
    refundVerified: sale.refundSummary?.verified ?? null,
    cancelledRefundCount: sale.refundSummary?.cancelledRefundCount ?? null
  }
}

/**
 * Maps sold product snapshots and verified line amounts to the inbox.
 * @param sale - Sale with recorded products and customizations.
 * @returns Commercial detail using historical values.
 */
export function mapInboxDetail(sale: InboxSaleSnapshot): InboxCommercialDetail {
  return {
    summary: mapInboxSummary(sale),
    financial: mapInboxFinancials(sale),
    products: mapProductLines(sale.shoppingCarts ?? [], {
      verifiedLines: isInboxBreakdownVerified(sale.financials) ? sale.financials?.calculated?.lines ?? [] : []
    })
  }
}
