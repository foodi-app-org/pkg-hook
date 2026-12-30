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
  /** Effect of the content corrections applied in the interval (new − replaced value), already inside gross and net. */
  corrections?: number
  correctionCount?: number
  status: SalesTrendPointStatus
  /** Requested catalog metrics, in request order (only when `metrics` was asked for). */
  metrics?: DashboardMetricValue[]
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
  /** Ticket del periodo AL CORTE: un periodo cerrado no cambia por devoluciones posteriores. */
  averageTicket: number
  /** El mismo ticket con las ventas del periodo actualizadas a hoy (descuenta devoluciones posteriores al corte). */
  currentNetAverageTicket: number
  totalDiscounts: number
  totalTaxes: number
  totalTips: number
  totalDelivery: number
  totalUnitsSold: number
  totalRefundCount: number
  /** Sales whose content was corrected in the period (count once, with their final value). */
  totalCorrectedSales?: number
  /** Effect of those corrections, already inside the gross and net sales. */
  totalCorrections?: number
  pendingRefunds: number
  cancelledOrders: number
  partiallyRefundedOrders: number
  fullyRefundedOrders: number
  /** Totals of the requested catalog metrics (only when `metrics` was asked for). */
  metrics?: DashboardMetricTotal[]
  coverage?: DashboardMetricCoverage | null
  /** Server notes about how the figures were obtained (e.g. incomplete costs). */
  notes?: string[]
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
  /** Catalog-driven financial metrics (empty without a catalog or `metrics` in the request). */
  financial: FinancialMetric[]
  /** True when the period is still open: totals and the comparison are partial. */
  isPartial: boolean
  /** Number of intervals compared with the previous period. */
  comparableIntervals: number
  hasSales: boolean
  hasRefunds: boolean
  /** Content corrections per interval: they explain a negative figure without refunds. */
  corrections: SalesTrendCorrection[]
  /** True when no interval has any movement at all. */
  isEmpty: boolean
}

export interface SalesTrendCorrection {
  /** New − replaced value of the sales corrected in the interval. */
  amount: number
  count: number
}

/** Findings of an additive indicator over the finished intervals. */
export interface SalesTrendInsights {
  /** Finished intervals considered. */
  intervals: number
  /** Finished intervals without sales, refunds or corrections. */
  idleIntervals: number
  best: { index: number, value: number } | null
  worst: { index: number, value: number } | null
  average: number
  median: number
}

/* ---------- Metric catalog and financial metrics (server contract) ---------- */

export type DashboardMetricGroup = 'SALES' | 'PROFITABILITY' | 'COSTS' | 'LOSSES' | 'PURCHASES' | 'TAXES'

export type DashboardMetricUnit = 'MONEY' | 'COUNT' | 'PERCENT'

export type DashboardChartKind = 'LINE' | 'BAR' | 'AREA'

/** Single source of labels, units, chart kind and sign of every metric. */
export interface DashboardMetricDefinition {
  id: string
  group: DashboardMetricGroup
  unit: DashboardMetricUnit
  label: string
  description: string
  additive: boolean
  chart: DashboardChartKind
  /** A negative value (or a drop) is a loss, not just a smaller figure. */
  negativeIsBad: boolean
}

/** `value: null` = not determinable (never zero). */
export interface DashboardMetricValue {
  id: string
  value: number | null
}

export interface DashboardMetricTotal {
  id: string
  value: number | null
  previous: number | null
  changeAbs: number | null
  changePct: number | null
}

export interface DashboardMetricCoverage {
  unitsPct: number | null
  amountPct: number | null
  soldUnits: number
  unknownCostUnits: number
}

export type DashboardProfitabilityDimension = 'PRODUCT' | 'CATEGORY'

export type DashboardProfitabilityOrder = 'PROFIT_DESC' | 'PROFIT_ASC' | 'MARGIN_ASC' | 'MARGIN_DESC'

export interface DashboardProfitabilityRow {
  dimension: string
  id: string | null
  name: string | null
  units: number
  revenueExTax: number | null
  cost: number | null
  profit: number | null
  marginPct: number | null
  markupPct: number | null
  profitSharePct: number | null
  unknownCostUnits: number
  belowCost: boolean
  /** Verdict of the server's single profitability engine (same as the product diagnosis). */
  verdict: ProfitVerdict
}

/** PROFITABLE | LOW_MARGIN (below the store target) | BREAK_EVEN | LOSS | UNKNOWN (missing price, tax or cost). */
export type ProfitVerdict = 'PROFITABLE' | 'LOW_MARGIN' | 'BREAK_EVEN' | 'LOSS' | 'UNKNOWN'

export interface DashboardProfitability {
  rows: DashboardProfitabilityRow[]
  total: number
  coverage: DashboardMetricCoverage | null
  notes: string[]
}

/** A component of a derived metric (e.g. gross profit for the margin), per interval. */
export interface FinancialMetricComponent {
  id: string
  label: string
  unit: DashboardMetricUnit
  values: Array<number | null>
}

/** A catalog metric ready to plot: series, previous period and totals. */
export interface FinancialMetric {
  id: string
  definition: DashboardMetricDefinition
  /** One value per interval; `null` = not determinable (a gap, never zero). */
  values: Array<number | null>
  /** Previous period aligned by interval index. */
  previousValues: Array<number | null>
  total: number | null
  previous: number | null
  changeAbs: number | null
  changePct: number | null
  /** False when neither a total nor any interval has a figure. */
  determinable: boolean
  /** Why it cannot be shown (set when `determinable` is false). */
  insufficientReason?: string
  /** Components for the tooltip, only those requested alongside the metric. */
  components: FinancialMetricComponent[]
}

export interface FinancialMetricUnitGroup {
  unit: DashboardMetricUnit
  metrics: FinancialMetric[]
}
