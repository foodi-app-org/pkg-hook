import {
  buildFinancialMetrics,
  buildRequestedMetricIds,
  changeTone,
  computeChange,
  groupFinancialMetricsByUnit,
  groupMetricCatalog,
  isCoveragePartial
} from './financialMetrics'
import { buildSalesTrendModel } from './metrics'

import type { DashboardMetricDefinition, SalesTrend, SalesTrendPoint } from './types'

const def = (patch: Partial<DashboardMetricDefinition> & { id: string }): DashboardMetricDefinition => ({
  group: 'SALES',
  unit: 'MONEY',
  label: patch.id,
  description: '',
  additive: true,
  chart: 'LINE',
  negativeIsBad: false,
  ...patch
})

const CATALOG: DashboardMetricDefinition[] = [
  def({ id: 'net_sales', label: 'Ventas netas' }),
  def({ id: 'orders', unit: 'COUNT', label: 'Pedidos' }),
  def({ id: 'gross_profit', group: 'PROFITABILITY', label: 'Utilidad bruta', negativeIsBad: true }),
  def({ id: 'revenue_ex_tax', label: 'Ingreso sin impuestos' }),
  def({ id: 'delivery_income', label: 'Domicilios del comercio' }),
  def({ id: 'gross_margin', group: 'PROFITABILITY', unit: 'PERCENT', additive: false, negativeIsBad: true, label: 'Margen bruto' }),
  def({ id: 'tax_collected', group: 'TAXES' })
]

const point = (bucket: string, metrics: Array<[string, number | null]>, status: SalesTrendPoint['status'] = 'closed'): SalesTrendPoint => ({
  bucket,
  revenue: 0,
  orders: 0,
  grossRevenue: 0,
  refunds: 0,
  refundCount: 0,
  discounts: 0,
  taxes: 0,
  tips: 0,
  delivery: 0,
  unitsSold: 0,
  averageTicket: 0,
  status,
  metrics: metrics.map(([id, value]) => ({ id, value }))
})

const trendOf = (patch: Partial<SalesTrend> = {}): SalesTrend => ({
  granularity: 'day',
  points: [],
  previousPoints: [],
  range: { startAt: '', endAt: '', timezone: 'America/Bogota' },
  previousRange: { startAt: '', endAt: '', timezone: 'America/Bogota' },
  isPartial: false,
  asOf: '',
  totalRevenue: 0,
  totalGrossRevenue: 0,
  totalRefunds: 0,
  totalOrders: 0,
  totalGrossOrders: 0,
  averageTicket: 0,
  totalDiscounts: 0,
  totalTaxes: 0,
  totalTips: 0,
  totalDelivery: 0,
  totalUnitsSold: 0,
  totalRefundCount: 0,
  pendingRefunds: 0,
  cancelledOrders: 0,
  partiallyRefundedOrders: 0,
  fullyRefundedOrders: 0,
  ...patch
})

describe('buildRequestedMetricIds', () => {
  it('keeps the selection order and appends the components of derived metrics', () => {
    expect(buildRequestedMetricIds(['gross_margin', 'net_sales'], CATALOG))
      .toEqual(['gross_margin', 'net_sales', 'gross_profit', 'revenue_ex_tax', 'delivery_income'])
  })

  it('drops ids the catalog does not offer and duplicates', () => {
    expect(buildRequestedMetricIds(['net_sales', 'ghost', 'net_sales'], CATALOG)).toEqual(['net_sales'])
  })
})

describe('groupMetricCatalog', () => {
  it('orders groups and omits the ones the server did not send', () => {
    const groups = groupMetricCatalog(CATALOG)
    expect(groups.map((group) => group.group)).toEqual(['SALES', 'PROFITABILITY', 'TAXES'])
    expect(groups[1].label).toBe('Rentabilidad')
  })
})

describe('buildFinancialMetrics', () => {
  it('aligns values with the previous period and keeps null as null', () => {
    const trend = trendOf({
      points: [point('d1', [['net_sales', 100]]), point('d2', [['net_sales', null]]), point('d3', [['net_sales', 0]])],
      previousPoints: [point('p1', [['net_sales', 50]]), point('p2', [['net_sales', 70]])],
      metrics: [{ id: 'net_sales', value: 100, previous: 120, changeAbs: -20, changePct: -16.67 }]
    })
    const [metric] = buildFinancialMetrics(trend, CATALOG, ['net_sales'])
    expect(metric.values).toEqual([100, null, 0])
    expect(metric.previousValues).toEqual([50, 70, null])
    expect(metric.changeAbs).toBe(-20)
    expect(metric.changePct).toBe(-16.67)
  })

  it('computes the variation when the server omits it, without a base for a zero previous', () => {
    const base = { points: [point('d1', [['net_sales', 150]])] }
    const [up] = buildFinancialMetrics(
      trendOf({ ...base, metrics: [{ id: 'net_sales', value: 150, previous: 100, changeAbs: null, changePct: null }] }),
      CATALOG,
      ['net_sales']
    )
    expect(up.changeAbs).toBe(50)
    expect(up.changePct).toBe(50)
    const [zero] = buildFinancialMetrics(
      trendOf({ ...base, metrics: [{ id: 'net_sales', value: 150, previous: 0, changeAbs: null, changePct: null }] }),
      CATALOG,
      ['net_sales']
    )
    expect(zero.changeAbs).toBe(150)
    expect(zero.changePct).toBeNull()
  })

  it('flags a metric with no figure at all as not determinable', () => {
    const trend = trendOf({
      points: [point('d1', [['gross_profit', null]]), point('d2', [['gross_profit', null]])],
      metrics: [{ id: 'gross_profit', value: null, previous: null, changeAbs: null, changePct: null }]
    })
    const [metric] = buildFinancialMetrics(trend, CATALOG, ['gross_profit'])
    expect(metric.determinable).toBe(false)
    expect(metric.total).toBeNull()
    expect(metric.values).toEqual([null, null])
    expect(metric.insufficientReason).toBeTruthy()
  })

  it('skips metrics missing from the catalog and returns nothing without one', () => {
    const trend = trendOf({
      points: [point('d1', [['ghost', 1], ['net_sales', 2]])],
      metrics: [{ id: 'ghost', value: 1, previous: null, changeAbs: null, changePct: null }]
    })
    expect(buildFinancialMetrics(trend, CATALOG, ['ghost', 'net_sales']).map((metric) => metric.id)).toEqual(['net_sales'])
    expect(buildFinancialMetrics(trend, [], ['net_sales'])).toEqual([])
  })

  it('never draws future intervals as zero', () => {
    const trend = trendOf({
      points: [point('d1', [['net_sales', 10]]), point('d2', [['net_sales', 0]], 'future')]
    })
    expect(buildFinancialMetrics(trend, CATALOG, ['net_sales'])[0].values).toEqual([10, null])
  })

  it('accumulates only additive metrics and stops at a figure it cannot determine', () => {
    const trend = trendOf({
      points: [
        point('d1', [['net_sales', 10], ['gross_margin', 30]]),
        point('d2', [['net_sales', 5.1], ['gross_margin', 40]]),
        point('d3', [['net_sales', null], ['gross_margin', 20]]),
        point('d4', [['net_sales', 3], ['gross_margin', 10]])
      ]
    })
    const [net, margin] = buildFinancialMetrics(trend, CATALOG, ['net_sales', 'gross_margin'], 'cumulative')
    expect(net.values).toEqual([10, 15.1, null, null])
    expect(margin.values).toEqual([30, 40, 20, 10])
  })

  it('exposes the components that were requested next to a derived metric', () => {
    const trend = trendOf({
      points: [point('d1', [['gross_margin', 25], ['gross_profit', 50], ['revenue_ex_tax', 200]])]
    })
    const [margin] = buildFinancialMetrics(trend, CATALOG, ['gross_margin'])
    expect(margin.components.map((component) => [component.id, component.values])).toEqual([
      ['gross_profit', [50]],
      ['revenue_ex_tax', [200]]
    ])
  })
})

describe('groupFinancialMetricsByUnit', () => {
  it('returns one family per unit, money first', () => {
    const trend = trendOf({
      points: [point('d1', [['gross_margin', 1], ['orders', 2], ['net_sales', 3]])]
    })
    const metrics = buildFinancialMetrics(trend, CATALOG, ['gross_margin', 'orders', 'net_sales'])
    const groups = groupFinancialMetricsByUnit(metrics)
    expect(groups.map((group) => group.unit)).toEqual(['MONEY', 'COUNT', 'PERCENT'])
    expect(groups[0].metrics.map((metric) => metric.id)).toEqual(['net_sales'])
  })
})

describe('computeChange / changeTone / isCoveragePartial', () => {
  it('rounds to cents and refuses a percentage without base', () => {
    expect(computeChange(10.005, 5)).toEqual({ changeAbs: 5.01, changePct: 100.1 })
    expect(computeChange(null, 5)).toEqual({ changeAbs: null, changePct: null })
    expect(computeChange(5, 0)).toEqual({ changeAbs: 5, changePct: null })
  })

  it('judges the variation only when a drop is bad', () => {
    expect(changeTone({ negativeIsBad: true }, -3)).toBe('bad')
    expect(changeTone({ negativeIsBad: true }, 3)).toBe('good')
    expect(changeTone({ negativeIsBad: false }, -3)).toBe('neutral')
    expect(changeTone({ negativeIsBad: true }, null)).toBe('neutral')
  })

  it('reports partial coverage by units, amount or unknown costs', () => {
    expect(isCoveragePartial(null)).toBe(false)
    expect(isCoveragePartial({ unitsPct: 100, amountPct: 100, soldUnits: 5, unknownCostUnits: 0 })).toBe(false)
    expect(isCoveragePartial({ unitsPct: 80, amountPct: 100, soldUnits: 5, unknownCostUnits: 1 })).toBe(true)
    expect(isCoveragePartial({ unitsPct: null, amountPct: 90, soldUnits: 0, unknownCostUnits: 0 })).toBe(true)
  })
})

describe('buildSalesTrendModel with a catalog', () => {
  it('keeps the legacy model and adds the financial series', () => {
    const trend = trendOf({
      points: [point('d1', [['net_sales', 10]])],
      metrics: [{ id: 'net_sales', value: 10, previous: null, changeAbs: null, changePct: null }]
    })
    const withCatalog = buildSalesTrendModel(trend, 'interval', CATALOG, ['net_sales'])!
    expect(withCatalog.financial.map((metric) => metric.id)).toEqual(['net_sales'])
    expect(buildSalesTrendModel(trend)!.financial).toEqual([])
  })
})
