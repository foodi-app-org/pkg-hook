import { buildFinancialMetrics } from './financialMetrics'

import type {
  DashboardMetricDefinition,
  SalesMetric,
  SalesMetricGroup,
  SalesMetricId,
  SalesMetricUnit,
  SalesTrend,
  SalesTrendMode,
  SalesTrendModel,
  SalesTrendPoint
} from './types'

/**
 * Pure adapter from the `getDashboardSalesTrend` payload to plot-ready sales
 * metrics. It does not redefine any business rule: every figure comes from the
 * backend, and the only arithmetic here (accumulating, ratios of totals,
 * comparison) is done on integer minor units to stay exact.
 */

const CENTS = 100

/**
 * Integer minor units of a 2-decimal amount (exact for the backend's figures).
 * @param value - Amount in major units.
 * @returns The amount in integer minor units.
 */
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const safeMinor = (value: number, scale: number): number | null => {
  const scaled = value * scale
  const result = Math.round(scaled)
  // GraphQL money is emitted in whole minor units. A half cent or fractional
  // count is incomplete data, not a value the chart may silently round.
  return Number.isSafeInteger(result) && Math.abs(scaled - result) <= 1e-6 ? result : null
}
const toMinor = (value: number): number => safeMinor(value, CENTS) ?? Number.NaN

type Definition = {
  id: SalesMetricId
  label: string
  group: SalesMetricGroup
  unit: SalesMetricUnit
  formula: string
  /** Additive figure of an interval. */
  pick?: (point: SalesTrendPoint) => number
  /** Ratio of two additive figures: `numerator ÷ denominator` (× 100 for percent). */
  ratio?: {
    numerator: (point: SalesTrendPoint) => number
    denominator: (point: SalesTrendPoint) => number
    /** A negative numerator has no meaning (a ticket below zero): the interval has no figure. */
    positiveOnly?: boolean
  }
  /** Authoritative period total from the backend, when it has one. */
  total?: (trend: SalesTrend) => number
  unavailableReason?: string
}

const DEFINITIONS: readonly Definition[] = [
  {
    id: 'net',
    label: 'Ventas netas',
    group: 'Ventas',
    unit: 'money',
    formula: 'Ventas brutas − devoluciones confirmadas en el periodo. Puede ser negativa.',
    pick: (point) => point.revenue,
    total: (trend) => trend.totalRevenue
  },
  {
    id: 'gross',
    label: 'Ventas brutas',
    group: 'Ventas',
    unit: 'money',
    formula: 'Ventas concluidas del periodo, después de descuento y antes de devoluciones. No incluye propina ni domicilio.',
    pick: (point) => point.grossRevenue,
    total: (trend) => trend.totalGrossRevenue
  },
  {
    id: 'refunds',
    label: 'Devoluciones',
    group: 'Ventas',
    unit: 'money',
    formula: 'Devoluciones completadas, en la fecha en que se confirmaron (aunque la venta sea de otro periodo). Las pendientes no restan.',
    pick: (point) => point.refunds,
    total: (trend) => trend.totalRefunds
  },
  {
    id: 'discounts',
    label: 'Descuentos',
    group: 'Ventas',
    unit: 'money',
    formula: 'Dinero descontado en las ventas concluidas. Ya está restado de las ventas brutas.',
    pick: (point) => point.discounts,
    total: (trend) => trend.totalDiscounts
  },
  {
    id: 'netExTax',
    label: 'Ingreso sin impuestos',
    group: 'Impuestos',
    unit: 'money',
    formula: 'Ventas netas − impuestos recaudados. Es el ingreso propio del comercio.',
    pick: (point) => (toMinor(point.revenue) - toMinor(point.taxes)) / CENTS
  },
  {
    id: 'taxes',
    label: 'Impuestos recaudados',
    group: 'Impuestos',
    unit: 'money',
    formula: 'Impuesto de la mercancía (incluido + agregado) menos el impuesto devuelto en el periodo. Se cuenta una sola vez.',
    pick: (point) => point.taxes,
    total: (trend) => trend.totalTaxes
  },
  {
    id: 'tips',
    label: 'Propinas',
    group: 'Operaciones',
    unit: 'money',
    formula: 'Propinas recaudadas para el personal. No son ingreso del comercio ni se incluyen en las ventas.',
    pick: (point) => point.tips,
    total: (trend) => trend.totalTips
  },
  {
    id: 'delivery',
    label: 'Domicilios',
    group: 'Operaciones',
    unit: 'money',
    formula: 'Domicilios cobrados. No forman parte de la mercancía ni de las ventas.',
    pick: (point) => point.delivery,
    total: (trend) => trend.totalDelivery
  },
  {
    id: 'orders',
    label: 'Pedidos',
    group: 'Operaciones',
    unit: 'count',
    formula: 'Ventas concluidas creadas en el periodo, devueltas o no.',
    pick: (point) => point.orders,
    total: (trend) => trend.totalGrossOrders
  },
  {
    id: 'units',
    label: 'Unidades vendidas',
    group: 'Operaciones',
    unit: 'count',
    formula: 'Unidades de las ventas concluidas del periodo.',
    pick: (point) => point.unitsSold,
    total: (trend) => trend.totalUnitsSold
  },
  {
    id: 'averageTicket',
    label: 'Ticket promedio',
    group: 'Operaciones',
    unit: 'money',
    formula: 'Por intervalo: ventas brutas ÷ pedidos del intervalo. Total del periodo: neto de las ventas efectivas ÷ su cantidad. Nunca es un promedio de promedios.',
    ratio: { numerator: (point) => point.grossRevenue, denominator: (point) => point.orders, positiveOnly: true },
    total: (trend) => trend.averageTicket
  },
  {
    id: 'refundRate',
    label: '% devoluciones',
    group: 'Operaciones',
    unit: 'percent',
    formula: 'Devoluciones confirmadas ÷ ventas brutas del mismo periodo.',
    ratio: { numerator: (point) => point.refunds, denominator: (point) => point.grossRevenue }
  },
  {
    id: 'cogs',
    label: 'Costo de mercancía',
    group: 'Rentabilidad',
    unit: 'money',
    formula: 'Costo histórico de los productos vendidos.',
    unavailableReason: 'La venta no guarda el costo del producto al momento de vender, así que no hay costo histórico confiable.'
  },
  {
    id: 'grossProfit',
    label: 'Utilidad bruta',
    group: 'Rentabilidad',
    unit: 'money',
    formula: 'Ingreso sin impuestos − costo de mercancía.',
    unavailableReason: 'Depende del costo histórico de la mercancía, que el sistema aún no registra por venta.'
  }
]

/** Order in which the indicators are offered. */
export const SALES_METRIC_IDS: readonly SalesMetricId[] = DEFINITIONS.map((definition) => definition.id)

const scaleOf = (unit: SalesMetricUnit): number => (unit === 'count' ? 1 : CENTS)

/**
 * Exact ratio of two amounts expressed in minor units.
 *
 * @param numerator - Numerator in minor units.
 * @param denominator - Denominator in minor units.
 * @param percent - Whether the result is a percentage.
 * @param denominatorScale - Minor units per unit of the denominator.
 * @returns The ratio rounded to 2 decimals, or null without a positive denominator.
 */
const divide = (numerator: number, denominator: number, percent: boolean, denominatorScale: number): number | null => {
  if (denominator <= 0 || !Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)) return null
  // Round in integers: numerator is cents, and the result is cents of money
  // or hundredths of a percent. Negative ties follow Math.round (toward zero).
  const scaled = BigInt(numerator) * BigInt(percent ? 100 * CENTS : denominatorScale)
  const base = BigInt(denominator)
  const magnitude = scaled < 0n ? -scaled : scaled
  const whole = magnitude / base
  const remainder = magnitude % base
  const twice = remainder * 2n
  const rounded = whole + (twice > base || (scaled >= 0n && twice === base) ? 1n : 0n)
  const signed = scaled < 0n ? -rounded : rounded
  return signed <= BigInt(Number.MAX_SAFE_INTEGER) && signed >= BigInt(Number.MIN_SAFE_INTEGER)
    ? Number(signed) / CENTS
    : null
}

type Series = { values: Array<number | null>, total: number | null, complete: boolean }

/**
 * Builds the series of one metric for a set of points.
 *
 * @param definition - Metric definition.
 * @param points - Trend intervals.
 * @param mode - Interval or accumulated view.
 * @param until - Exclusive index up to which intervals have a confirmed figure.
 * @returns Values per interval and their total over `[0, until)`.
 */
const buildSeries = (
  definition: Definition,
  points: readonly SalesTrendPoint[],
  mode: SalesTrendMode,
  until: number
): Series => {
  const scale = scaleOf(definition.unit)

  if (definition.pick) {
    const pick = definition.pick
    let running = 0
    let complete = true
    const values = points.map((point, index): number | null => {
      if (index >= until) return null
      const raw = pick(point)
      const minor = isNumber(raw) ? safeMinor(raw, scale) : null
      if (minor === null || !Number.isSafeInteger(running + minor)) { complete = false; return null }
      running += minor
      if (mode === 'cumulative' && !complete) return null
      return (mode === 'cumulative' ? running : minor) / scale
    })
    return { values, total: complete ? running / scale : null, complete }
  }

  if (definition.ratio) {
    const { numerator, denominator, positiveOnly = false } = definition.ratio
    const percent = definition.unit === 'percent'
    // Denominator: money for a percentage, a count for the ticket.
    const denominatorScale = percent ? CENTS : 1
    // Corrections of older sales can leave an interval with a negative gross amount.
    const ratioOf = (top: number, bottom: number): number | null =>
      (positiveOnly && top < 0 ? null : divide(top, bottom, percent, denominatorScale))
    let sumNumerator = 0
    let sumDenominator = 0
    let complete = true
    const values = points.map((point, index): number | null => {
      if (index >= until) return null
      const rawTop = numerator(point)
      const rawBottom = denominator(point)
      const top = isNumber(rawTop) ? safeMinor(rawTop, CENTS) : null
      const bottom = isNumber(rawBottom) ? safeMinor(rawBottom, denominatorScale) : null
      if (top === null || bottom === null || !Number.isSafeInteger(sumNumerator + top) || !Number.isSafeInteger(sumDenominator + bottom)) {
        complete = false
        return null
      }
      sumNumerator += top
      sumDenominator += bottom
      // Accumulated ratio = Σ numerator ÷ Σ denominator, not a mean of ratios.
      return mode === 'cumulative' ? (complete ? ratioOf(sumNumerator, sumDenominator) : null) : ratioOf(top, bottom)
    })
    return { values, total: complete ? ratioOf(sumNumerator, sumDenominator) : null, complete }
  }

  return { values: points.map(() => null), total: null, complete: false }
}

/**
 * Percentage change that never claims a growth it cannot express.
 *
 * @param current - Current figure.
 * @param previous - Previous figure.
 * @returns Change in percent (2 decimals), or null without a non-zero base.
 */
export const percentageChange = (current: number | null, previous: number | null): number | null => {
  if (current === null || previous === null || previous === 0) return null
  const change = ((current - previous) / Math.abs(previous)) * 100
  return Number.isFinite(change) ? Math.round(change * 100) / 100 : null
}

/**
 * Turns the backend trend into the model consumed by the sales chart.
 *
 * Future intervals carry no figure (they are not "zero sales"), and the
 * comparison with the previous period only uses the intervals already started,
 * so an open period is compared against the equivalent stretch, not the whole.
 *
 * @param trend - `getDashboardSalesTrend` payload.
 * @param mode - `interval` (default) or `cumulative`.
 * @param catalog - Server metric catalog; without it `financial` is empty.
 * @param metricIds - Catalog metrics to build (default: those the payload carries).
 * @returns The chart model, or null without a payload.
 */
export const buildSalesTrendModel = (
  trend: SalesTrend | null | undefined,
  mode: SalesTrendMode = 'interval',
  catalog: readonly DashboardMetricDefinition[] = [],
  metricIds?: readonly string[]
): SalesTrendModel | null => {
  if (!trend || !Array.isArray(trend.points)) return null

  const points = trend.points
  const previousPoints = Array.isArray(trend.previousPoints) ? trend.previousPoints : []
  const firstFuture = points.findIndex((point) => point.status === 'future')
  const started = firstFuture === -1 ? points.length : firstFuture
  const comparable = Math.min(started, previousPoints.length)
  const isPartial = Boolean(trend.isPartial) || started < points.length

  const metrics = {} as Record<SalesMetricId, SalesMetric>
  for (const definition of DEFINITIONS) {
    const available = Boolean(definition.pick ?? definition.ratio)
    const current = buildSeries(definition, points, mode, started)
    const previous = buildSeries(definition, previousPoints, mode, previousPoints.length)
    // Like for like: both periods over the intervals already started.
    const comparableCurrent = !isPartial || comparable === started
      ? current.total
      : buildSeries(definition, points, 'interval', comparable).total
    const comparablePrevious = !previousPoints.length ? null
      : !isPartial || comparable === previousPoints.length ? previous.total
        : buildSeries(definition, previousPoints, 'interval', comparable).total
    const backendTotal = definition.total ? definition.total(trend) : undefined

    metrics[definition.id] = {
      id: definition.id,
      label: definition.label,
      group: definition.group,
      unit: definition.unit,
      formula: definition.formula,
      available,
      unavailableReason: definition.unavailableReason,
      additive: Boolean(definition.pick),
      values: current.values,
      previousValues: points.map((_, index) => (index < previous.values.length ? previous.values[index] : null)),
      total: !available || !current.complete ? null : isNumber(backendTotal) && safeMinor(backendTotal, scaleOf(definition.unit)) !== null
        ? backendTotal : current.total,
      previousTotal: available ? comparablePrevious : null,
      comparableTotal: available ? comparableCurrent : null,
      change: available ? percentageChange(comparableCurrent, comparablePrevious) : null
    }
  }

  const hasSales = points.some((point) => point.orders > 0 || point.grossRevenue !== 0)
  const hasRefunds = points.some((point) => point.refundCount > 0 || point.refunds !== 0)

  return {
    granularity: trend.granularity,
    mode,
    buckets: points.map((point) => point.bucket),
    statuses: points.map((point) => point.status),
    metrics,
    financial: buildFinancialMetrics(trend, catalog, metricIds, mode),
    isPartial,
    comparableIntervals: comparable,
    hasSales,
    hasRefunds,
    corrections: points.map((point) => ({ amount: point.corrections ?? 0, count: point.correctionCount ?? 0 })),
    isEmpty: !hasSales && !hasRefunds
  }
}
