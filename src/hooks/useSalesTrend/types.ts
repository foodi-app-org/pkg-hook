/** Lifecycle of a trend interval against the instant the data was read at. */
export type SalesTrendPointStatus = 'closed' | 'open' | 'future'

export type SalesTrendGranularity = 'hour' | 'day' | 'week' | 'month'

/** One interval of the sales trend, as returned by `getDashboardSalesTrend`. */
export interface SalesTrendPoint {
  bucket: string
  /** Net sales: gross − refunds confirmed in the interval (may be negative). */
  revenue: number
  /** Concluded sales created in the interval. */
  orders: number
  grossRevenue: number
  refunds: number
  refundCount: number
  discounts: number
  taxes: number
  tips: number
  delivery: number
  unitsSold: number
  averageTicket: number
  status: SalesTrendPointStatus
}

export interface SalesTrendRange {
  startAt: string
  endAt: string
  timezone: string
}

export interface SalesTrend {
  granularity: SalesTrendGranularity
  points: SalesTrendPoint[]
  previousPoints: SalesTrendPoint[]
  range: SalesTrendRange
  previousRange: SalesTrendRange
  isPartial: boolean
  asOf: string
  totalRevenue: number
  totalGrossRevenue: number
  totalRefunds: number
  totalOrders: number
  totalGrossOrders: number
  averageTicket: number
  totalDiscounts: number
  totalTaxes: number
  totalTips: number
  totalDelivery: number
  totalUnitsSold: number
  totalRefundCount: number
  pendingRefunds: number
  cancelledOrders: number
  partiallyRefundedOrders: number
  fullyRefundedOrders: number
}

export type SalesTrendMode = 'interval' | 'cumulative'

export type SalesMetricUnit = 'money' | 'count' | 'percent'

export type SalesMetricGroup = 'Ventas' | 'Impuestos' | 'Operaciones' | 'Rentabilidad'

export type SalesMetricId =
  | 'net'
  | 'gross'
  | 'refunds'
  | 'discounts'
  | 'netExTax'
  | 'taxes'
  | 'tips'
  | 'delivery'
  | 'orders'
  | 'units'
  | 'averageTicket'
  | 'refundRate'
  | 'cogs'
  | 'grossProfit'

/** A sales indicator ready to plot. Values are never rounded or clamped here. */
export interface SalesMetric {
  id: SalesMetricId
  label: string
  group: SalesMetricGroup
  unit: SalesMetricUnit
  /** How the figure is obtained, for the breakdown. */
  formula: string
  /** False when the system has no reliable data for it. */
  available: boolean
  /** Why it is not available. */
  unavailableReason?: string
  /** Additive metrics: Σ intervals = period total. Ratios are not additive. */
  additive: boolean
  /** One value per interval (interval or accumulated view); null = no figure. */
  values: Array<number | null>
  /** Same series for the previous period, aligned by index. */
  previousValues: Array<number | null>
  /** Period total (authoritative backend figure when it exists); null = unknown. */
  total: number | null
  /** Previous-period total over the comparable intervals; null = not comparable. */
  previousTotal: number | null
  /** Total of the current period over the same comparable intervals. */
  comparableTotal: number | null
  /** Percentage change vs. the previous period; null when it cannot be expressed. */
  change: number | null
}

export interface SalesTrendModel {
  granularity: SalesTrendGranularity
  mode: SalesTrendMode
  buckets: string[]
  statuses: SalesTrendPointStatus[]
  metrics: Record<SalesMetricId, SalesMetric>
  /** True when the period is still open: totals and the comparison are partial. */
  isPartial: boolean
  /** Number of intervals compared with the previous period. */
  comparableIntervals: number
  hasSales: boolean
  hasRefunds: boolean
  /** True when no interval has any movement at all. */
  isEmpty: boolean
}
