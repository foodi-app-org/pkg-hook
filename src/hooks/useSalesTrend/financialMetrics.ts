import type {
  DashboardMetricCoverage,
  DashboardMetricDefinition,
  DashboardMetricGroup,
  DashboardMetricTotal,
  DashboardMetricUnit,
  FinancialMetric,
  FinancialMetricComponent,
  FinancialMetricUnitGroup,
  SalesTrend,
  SalesTrendMode
} from './types'

/**
 * Pure adapters for the catalog-driven financial metrics. Labels, units, signs
 * and formulas come from the server catalog and every figure from the server;
 * the only arithmetic here is aligning series, accumulating additive ones and
 * the variation of a total when the server did not send it. A `null` figure is
 * "not determinable" and is never turned into zero.
 */

/** Order in which the groups are offered. */
export const FINANCIAL_GROUP_ORDER: readonly DashboardMetricGroup[] = [
  'SALES',
  'PROFITABILITY',
  'COSTS',
  'LOSSES',
  'PURCHASES',
  'TAXES'
]

export const FINANCIAL_GROUP_LABEL: Record<DashboardMetricGroup, string> = {
  SALES: 'Ventas',
  PROFITABILITY: 'Rentabilidad',
  COSTS: 'Costos',
  LOSSES: 'Pérdidas',
  PURCHASES: 'Compras',
  TAXES: 'Impuestos'
}

/** Charts are drawn per unit family, in this order. */
export const FINANCIAL_UNIT_ORDER: readonly DashboardMetricUnit[] = ['MONEY', 'COUNT', 'PERCENT']

export const FINANCIAL_UNIT_LABEL: Record<DashboardMetricUnit, string> = {
  MONEY: 'Dinero',
  COUNT: 'Cantidades',
  PERCENT: 'Porcentajes'
}

/** More lines than this stop being readable on one scale. */
export const MAX_SERIES_PER_CHART = 4

/**
 * Metrics a derived metric is made of, so the tooltip can show e.g.
 * "margen = utilidad bruta / (ingreso + domicilios)". They are requested next to the selection.
 */
export const FINANCIAL_METRIC_COMPONENTS: Readonly<Record<string, readonly string[]>> = {
  gross_margin: ['gross_profit', 'revenue_ex_tax', 'delivery_income'],
  markup: ['revenue_ex_tax', 'net_cogs'],
  avg_profit_per_sale: ['gross_profit', 'orders'],
  average_ticket: ['gross_sales', 'orders']
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const finiteOrNull = (value: unknown): number | null => (isNumber(value) ? value : null)

const round2 = (value: number): number => Math.round(value * 100) / 100

/**
 * Metric ids to request: the selection in order, then the missing components of
 * the derived ones (only those the catalog offers). Duplicates are dropped.
 *
 * @param selected - Ids chosen by the user, in order.
 * @param catalog - Server catalog.
 * @returns Ids for the `metrics` argument.
 */
export const buildRequestedMetricIds = (
  selected: readonly string[],
  catalog: readonly DashboardMetricDefinition[]
): string[] => {
  const known = new Set(catalog.map((definition) => definition.id))
  const result: string[] = []
  const add = (id: string): void => {
    if (known.has(id) && !result.includes(id)) result.push(id)
  }
  selected.forEach(add)
  selected.forEach((id) => (FINANCIAL_METRIC_COMPONENTS[id] ?? []).forEach(add))
  return result
}

/**
 * Catalog grouped for the selector. Groups the server did not send are omitted.
 *
 * @param catalog - Server catalog.
 * @returns Non-empty groups in display order.
 */
export const groupMetricCatalog = (
  catalog: readonly DashboardMetricDefinition[]
): Array<{ group: DashboardMetricGroup, label: string, metrics: DashboardMetricDefinition[] }> =>
  FINANCIAL_GROUP_ORDER
    .map((group) => ({
      group,
      label: FINANCIAL_GROUP_LABEL[group],
      metrics: catalog.filter((definition) => definition.group === group)
    }))
    .filter((entry) => entry.metrics.length > 0)

/**
 * Variation between a current and a previous figure. The absolute change needs
 * both; the percentage also needs a non-zero base.
 *
 * @param current - Current figure.
 * @param previous - Previous figure.
 * @returns Absolute and percentage change, null where they cannot be expressed.
 */
export const computeChange = (
  current: number | null,
  previous: number | null
): { changeAbs: number | null, changePct: number | null } => {
  if (current === null || previous === null) return { changeAbs: null, changePct: null }
  const changeAbs = round2(current - previous)
  const changePct = previous === 0 ? null : round2(((current - previous) / Math.abs(previous)) * 100)
  return { changeAbs, changePct }
}

const valuesById = (
  points: SalesTrend['points'] | undefined,
  id: string,
  length: number,
  until: number
): Array<number | null> =>
  Array.from({ length }, (_, index): number | null => {
    if (index >= until) return null
    const entry = points?.[index]?.metrics?.find((metric) => metric.id === id)
    return finiteOrNull(entry?.value)
  })

/**
 * Accumulated view of an additive series. After a figure that is not
 * determinable the running total is unknown, so it stays null from there on.
 *
 * @param values - Per-interval values.
 * @returns Running total per interval.
 */
const accumulate = (values: ReadonlyArray<number | null>): Array<number | null> => {
  let running: number | null = 0
  return values.map((value): number | null => {
    if (running === null || value === null) {
      running = null
      return null
    }
    running = round2(running + value)
    return running
  })
}

/**
 * Builds the plot-ready series of the requested catalog metrics.
 *
 * Metrics missing from the catalog are skipped (the catalog is the only source
 * of definitions). Future intervals carry no figure.
 *
 * @param trend - `getDashboardSalesTrend` payload requested with `metrics`.
 * @param catalog - Server catalog.
 * @param ids - Metrics to build, in order; default: every metric the payload carries.
 * @param mode - `interval` or `cumulative` (only additive metrics accumulate).
 * @returns One entry per metric.
 */
export const buildFinancialMetrics = (
  trend: SalesTrend | null | undefined,
  catalog: readonly DashboardMetricDefinition[],
  ids?: readonly string[],
  mode: SalesTrendMode = 'interval'
): FinancialMetric[] => {
  if (!trend || !Array.isArray(trend.points) || catalog.length === 0) return []

  const points = trend.points
  const previousPoints = Array.isArray(trend.previousPoints) ? trend.previousPoints : []
  const firstFuture = points.findIndex((point) => point.status === 'future')
  const started = firstFuture === -1 ? points.length : firstFuture
  const totals = new Map<string, DashboardMetricTotal>((trend.metrics ?? []).map((total) => [total.id, total]))
  const definitions = new Map(catalog.map((definition) => [definition.id, definition]))
  const requested = ids ?? (trend.metrics ?? []).map((total) => total.id)
  const wanted = requested.filter((id, index) => requested.indexOf(id) === index)

  const rawSeries = (id: string): Array<number | null> => valuesById(points, id, points.length, started)

  return wanted.flatMap((id): FinancialMetric[] => {
    const definition = definitions.get(id)
    if (!definition) return []

    const accumulates = mode === 'cumulative' && definition.additive
    const shape = (values: Array<number | null>): Array<number | null> => (accumulates ? accumulate(values) : values)

    const values = shape(rawSeries(id))
    const previousValues = shape(valuesById(previousPoints, id, points.length, previousPoints.length))
    const total = totals.get(id)
    const totalValue = finiteOrNull(total?.value)
    const previous = finiteOrNull(total?.previous)
    const serverAbs = finiteOrNull(total?.changeAbs)
    const serverPct = finiteOrNull(total?.changePct)
    const computed = computeChange(totalValue, previous)
    const determinable = totalValue !== null || values.some((value) => value !== null)

    const components = (FINANCIAL_METRIC_COMPONENTS[id] ?? []).flatMap((componentId): FinancialMetricComponent[] => {
      const componentDefinition = definitions.get(componentId)
      const present = points.some((point) => point.metrics?.some((metric) => metric.id === componentId))
      if (!componentDefinition || !present) return []
      return [{
        id: componentId,
        label: componentDefinition.label,
        unit: componentDefinition.unit,
        // Components explain a single interval: they are never accumulated.
        values: rawSeries(componentId)
      }]
    })

    return [{
      id,
      definition,
      values,
      previousValues,
      total: totalValue,
      previous,
      changeAbs: serverAbs ?? computed.changeAbs,
      changePct: serverPct ?? computed.changePct,
      determinable,
      insufficientReason: determinable
        ? undefined
        : 'El servidor no pudo determinar esta métrica con los datos del periodo.',
      components
    }]
  })
}

/**
 * Splits metrics by unit family so each family gets its own vertical scale.
 *
 * @param metrics - Metrics to plot.
 * @returns Non-empty families in display order (money, counts, percentages).
 */
export const groupFinancialMetricsByUnit = (metrics: readonly FinancialMetric[]): FinancialMetricUnitGroup[] =>
  FINANCIAL_UNIT_ORDER
    .map((unit) => ({ unit, metrics: metrics.filter((metric) => metric.definition.unit === unit) }))
    .filter((entry) => entry.metrics.length > 0)

/**
 * Whether the cost behind the profitability figures is incomplete.
 *
 * @param coverage - Server coverage.
 * @returns True when some sold units have no known cost or coverage is under 100 %.
 */
export const isCoveragePartial = (coverage: DashboardMetricCoverage | null | undefined): boolean => {
  if (!coverage) return false
  return coverage.unknownCostUnits > 0 ||
    (isNumber(coverage.unitsPct) && coverage.unitsPct < 100) ||
    (isNumber(coverage.amountPct) && coverage.amountPct < 100)
}

/**
 * Sign-aware tone of a variation: only metrics where a drop is bad
 * (`negativeIsBad`) are judged; the rest stay neutral.
 *
 * @param definition - Catalog definition.
 * @param change - Variation (absolute or percentage).
 * @returns `good`, `bad` or `neutral`.
 */
export const changeTone = (
  definition: Pick<DashboardMetricDefinition, 'negativeIsBad'>,
  change: number | null
): 'good' | 'bad' | 'neutral' => {
  if (change === null || change === 0 || !definition.negativeIsBad) return 'neutral'
  return change > 0 ? 'good' : 'bad'
}
