import { buildSalesTrendInsights } from './insights'
import { buildSalesTrendModel, percentageChange, SALES_METRIC_IDS } from './metrics'
import { buildSalesPeriodFilter, resolveSalesPeriodRange } from './periods'

import type { SalesTrend, SalesTrendPoint } from './types'

const point = (bucket: string, patch: Partial<SalesTrendPoint> = {}): SalesTrendPoint => {
  const base: SalesTrendPoint = {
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
    status: 'closed',
    ...patch
  }
  // Net is always gross − refunds unless the fixture states otherwise.
  return patch.revenue === undefined
    ? { ...base, revenue: Math.round(base.grossRevenue * 100 - base.refunds * 100) / 100 }
    : base
}

const trendOf = (points: SalesTrendPoint[], previousPoints: SalesTrendPoint[] = [], patch: Partial<SalesTrend> = {}): SalesTrend => {
  const cents = (pick: (p: SalesTrendPoint) => number): number =>
    points.reduce((sum, p) => sum + Math.round(pick(p) * 100), 0) / 100
  const orders = points.reduce((sum, p) => sum + p.orders, 0)
  return {
    granularity: 'day',
    points,
    previousPoints,
    range: { startAt: '2026-12-01T05:00:00.000Z', endAt: '2026-12-04T05:00:00.000Z', timezone: 'America/Bogota' },
    previousRange: { startAt: '2026-11-28T05:00:00.000Z', endAt: '2026-12-01T05:00:00.000Z', timezone: 'America/Bogota' },
    isPartial: false,
    asOf: '2026-12-05T00:00:00.000Z',
    totalRevenue: cents((p) => p.revenue),
    totalGrossRevenue: cents((p) => p.grossRevenue),
    totalRefunds: cents((p) => p.refunds),
    totalOrders: orders,
    totalGrossOrders: orders,
    averageTicket: orders > 0 ? Math.round((cents((p) => p.grossRevenue) * 100) / orders) / 100 : 0,
    totalDiscounts: cents((p) => p.discounts),
    totalTaxes: cents((p) => p.taxes),
    totalTips: cents((p) => p.tips),
    totalDelivery: cents((p) => p.delivery),
    totalUnitsSold: points.reduce((sum, p) => sum + p.unitsSold, 0),
    totalRefundCount: points.reduce((sum, p) => sum + p.refundCount, 0),
    pendingRefunds: 0,
    cancelledOrders: 0,
    partiallyRefundedOrders: 0,
    fullyRefundedOrders: 0,
    ...patch
  }
}

describe('buildSalesTrendModel', () => {
  it('keeps malformed ratios as missing instead of producing NaN in accumulated values', () => {
    const malformed = point('a', { grossRevenue: 10, orders: 1 })
    const invalid = { ...point('b', { grossRevenue: 20, orders: 2 }), grossRevenue: Number.NaN }
    const model = buildSalesTrendModel(trendOf([malformed, invalid, point('c', { grossRevenue: 30, orders: 3 })]), 'cumulative')!
    expect(model.metrics.averageTicket.values).toEqual([10, null, null])
    expect(model.metrics.refundRate.values).toEqual([0, null, null])
    expect(model.metrics.gross.values).toEqual([10, null, null])
    expect(model.metrics.averageTicket.total).toBeNull()
  })
  it('does not invent a cent from a fractional-cent payload', () => {
    const model = buildSalesTrendModel(trendOf([point('a', { revenue: 0.005, grossRevenue: 0.005, orders: 1 })]))!
    expect(model.metrics.net.values).toEqual([null])
    expect(model.metrics.net.total).toBeNull()
    expect(model.metrics.averageTicket.values).toEqual([null])
    expect(model.metrics.netExTax.values).toEqual([null])
  })

  it('rounds large valid ratios in integer minor units', () => {
    const model = buildSalesTrendModel(trendOf([point('a', { grossRevenue: 9999999999.99, refunds: 3333333333.33, orders: 3 })]))!
    expect(model.metrics.averageTicket.values).toEqual([3333333333.33])
    expect(model.metrics.refundRate.values).toEqual([33.33])
  })
  it('returns null without a payload', () => {
    expect(buildSalesTrendModel(null)).toBeNull()
    expect(buildSalesTrendModel(undefined)).toBeNull()
  })

  it('exposes every indicator and flags the ones without reliable data', () => {
    const model = buildSalesTrendModel(trendOf([point('2026-12-01', { grossRevenue: 100, orders: 1 })]))!
    expect(Object.keys(model.metrics).sort()).toEqual([...SALES_METRIC_IDS].sort())
    expect(model.metrics.cogs.available).toBe(false)
    expect(model.metrics.cogs.total).toBeNull()
    expect(model.metrics.cogs.values).toEqual([null])
    expect(model.metrics.cogs.unavailableReason).toMatch(/costo/i)
    expect(model.metrics.grossProfit.available).toBe(false)
    expect(model.metrics.net.available).toBe(true)
  })

  it('keeps additive metrics exact: Σ intervals = period total (no float drift)', () => {
    const points = Array.from({ length: 10 }, (_, index) => point(`2026-12-${String(index + 1).padStart(2, '0')}`, {
      grossRevenue: 0.1, orders: 1, discounts: 0.2, taxes: 0.01
    }))
    const model = buildSalesTrendModel(trendOf(points))!
    const sum = model.metrics.gross.values.reduce<number>((total, value) => total + Math.round((value ?? 0) * 100), 0)
    expect(sum).toBe(100)
    expect(model.metrics.gross.total).toBe(1)
    expect(model.metrics.discounts.total).toBe(2)
    expect(model.metrics.taxes.total).toBe(0.1)
  })

  it('accumulates on minor units', () => {
    const points = Array.from({ length: 10 }, (_, index) => point(`d${index}`, { grossRevenue: 0.1, orders: 1 }))
    const model = buildSalesTrendModel(trendOf(points), 'cumulative')!
    expect(model.metrics.gross.values).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1])
    expect(model.metrics.orders.values[9]).toBe(10)
    expect(model.mode).toBe('cumulative')
  })

  it('keeps a real negative net when refunds exceed the sales of the interval', () => {
    const model = buildSalesTrendModel(trendOf([
      point('2026-12-01', { grossRevenue: 500, orders: 2 }),
      point('2026-12-02', { grossRevenue: 0, refunds: 300, refundCount: 1 })
    ]))!
    expect(model.metrics.net.values).toEqual([500, -300])
    expect(model.metrics.net.total).toBe(200)
    expect(model.metrics.refunds.values).toEqual([0, 300])
    expect(model.hasRefunds).toBe(true)
  })

  it('separates a period with only refunds from an empty one', () => {
    const onlyRefunds = buildSalesTrendModel(trendOf([point('a', { refunds: 80, refundCount: 1 })]))!
    expect(onlyRefunds.hasSales).toBe(false)
    expect(onlyRefunds.hasRefunds).toBe(true)
    expect(onlyRefunds.isEmpty).toBe(false)
    expect(onlyRefunds.metrics.net.total).toBe(-80)

    const empty = buildSalesTrendModel(trendOf([point('a'), point('b')]))!
    expect(empty.isEmpty).toBe(true)
    expect(empty.metrics.net.values).toEqual([0, 0])
  })

  it('treats a fully discounted sale as a sale with zero amount', () => {
    const model = buildSalesTrendModel(trendOf([point('a', { grossRevenue: 0, discounts: 25000, orders: 1, unitsSold: 2 })]))!
    expect(model.hasSales).toBe(true)
    expect(model.isEmpty).toBe(false)
    expect(model.metrics.orders.total).toBe(1)
    expect(model.metrics.gross.total).toBe(0)
    expect(model.metrics.averageTicket.values).toEqual([0])
  })

  it('computes the ticket from totals, never as an average of averages', () => {
    const model = buildSalesTrendModel(trendOf([
      point('a', { grossRevenue: 100, orders: 1 }),
      point('b', { grossRevenue: 900, orders: 9 }),
      point('c', { grossRevenue: 0, orders: 0 })
    ]), 'cumulative')!
    // Interval tickets are 100 and 100; a naive mean with the empty day would be wrong.
    expect(model.metrics.averageTicket.values).toEqual([100, 100, 100])
    const uneven = buildSalesTrendModel(trendOf([
      point('a', { grossRevenue: 1000, orders: 1 }),
      point('b', { grossRevenue: 1000, orders: 9 })
    ]), 'cumulative')!
    // (1000 + 1000) ÷ (1 + 9) = 200, not (1000 + 111.11) ÷ 2.
    expect(uneven.metrics.averageTicket.values[1]).toBe(200)
    expect(uneven.metrics.averageTicket.additive).toBe(false)
  })

  it('has no ticket or refund rate without a denominator', () => {
    const model = buildSalesTrendModel(trendOf([point('a'), point('b', { grossRevenue: 200, orders: 2, refunds: 50, refundCount: 1 })]))!
    expect(model.metrics.averageTicket.values).toEqual([null, 100])
    expect(model.metrics.refundRate.values).toEqual([null, 25])
    expect(model.metrics.refundRate.total).toBe(25)
    expect(model.metrics.refundRate.unit).toBe('percent')
  })

  it('uses the backend ticket of the period (effective sales), not a local estimate', () => {
    const model = buildSalesTrendModel(trendOf(
      [point('a', { grossRevenue: 1000, orders: 2 })],
      [],
      { averageTicket: 437.5 }
    ))!
    expect(model.metrics.averageTicket.total).toBe(437.5)
  })

  it('does not count taxes twice: income without taxes = net − taxes', () => {
    const model = buildSalesTrendModel(trendOf([
      point('a', { grossRevenue: 119000, orders: 1, taxes: 19000 }),
      point('b', { grossRevenue: 59500, orders: 1, taxes: 9500, refunds: 11900 })
    ]))!
    expect(model.metrics.netExTax.values).toEqual([100000, 38100])
    expect(model.metrics.netExTax.total).toBe(138100)
    expect(model.metrics.taxes.total).toBe(28500)
  })

  it('keeps tips and delivery out of sales', () => {
    const model = buildSalesTrendModel(trendOf([point('a', { grossRevenue: 36000, orders: 1, tips: 5000, delivery: 4000 })]))!
    expect(model.metrics.gross.total).toBe(36000)
    expect(model.metrics.net.total).toBe(36000)
    expect(model.metrics.tips.total).toBe(5000)
    expect(model.metrics.delivery.total).toBe(4000)
  })

  it('does not present future intervals as zero sales', () => {
    const model = buildSalesTrendModel(trendOf([
      point('h09', { grossRevenue: 50, orders: 1 }),
      point('h10', { grossRevenue: 20, orders: 1, status: 'open' }),
      point('h11', { status: 'future' }),
      point('h12', { status: 'future' })
    ], [], { isPartial: true }))!
    expect(model.metrics.net.values).toEqual([50, 20, null, null])
    expect(model.metrics.orders.values).toEqual([1, 1, null, null])
    expect(model.statuses).toEqual(['closed', 'open', 'future', 'future'])
    expect(model.isPartial).toBe(true)
    const cumulative = buildSalesTrendModel(trendOf([
      point('h09', { grossRevenue: 50, orders: 1 }),
      point('h10', { status: 'future' })
    ]), 'cumulative')!
    expect(cumulative.metrics.net.values).toEqual([50, null])
  })

  it('compares against the equivalent stretch of the previous period', () => {
    const model = buildSalesTrendModel(trendOf(
      [
        point('h09', { grossRevenue: 100, orders: 1 }),
        point('h10', { grossRevenue: 50, orders: 1, status: 'open' }),
        point('h11', { status: 'future' })
      ],
      [
        point('p09', { grossRevenue: 60, orders: 1 }),
        point('p10', { grossRevenue: 40, orders: 1 }),
        point('p11', { grossRevenue: 900, orders: 5 })
      ],
      { isPartial: true }
    ))!
    // 150 vs 100 (the previous 900 belongs to an interval not started yet).
    expect(model.comparableIntervals).toBe(2)
    expect(model.metrics.net.comparableTotal).toBe(150)
    expect(model.metrics.net.previousTotal).toBe(100)
    expect(model.metrics.net.change).toBe(50)
    // The previous series is still drawn whole, aligned by index.
    expect(model.metrics.net.previousValues).toEqual([60, 40, 900])
  })

  it('has no comparison without previous data or with a zero base', () => {
    const noPrevious = buildSalesTrendModel(trendOf([point('a', { grossRevenue: 10, orders: 1 })]))!
    expect(noPrevious.metrics.net.previousTotal).toBeNull()
    expect(noPrevious.metrics.net.change).toBeNull()
    expect(noPrevious.metrics.net.previousValues).toEqual([null])

    const zeroBase = buildSalesTrendModel(trendOf([point('a', { grossRevenue: 10, orders: 1 })], [point('p')]))!
    expect(zeroBase.metrics.net.previousTotal).toBe(0)
    expect(zeroBase.metrics.net.change).toBeNull()
  })
})

describe('percentageChange', () => {
  it('is finite or null, and signed against the magnitude of the base', () => {
    expect(percentageChange(150, 100)).toBe(50)
    expect(percentageChange(50, 100)).toBe(-50)
    expect(percentageChange(100, -50)).toBe(300)
    expect(percentageChange(10, 0)).toBeNull()
    expect(percentageChange(null, 10)).toBeNull()
    expect(percentageChange(10, null)).toBeNull()
  })
})

describe('sales periods', () => {
  it('resolves every preset as an inclusive calendar range', () => {
    const today = '2026-03-15'
    expect(resolveSalesPeriodRange('today', today)).toEqual({ from: '2026-03-15', to: '2026-03-15' })
    expect(resolveSalesPeriodRange('yesterday', today)).toEqual({ from: '2026-03-14', to: '2026-03-14' })
    expect(resolveSalesPeriodRange('last7', today)).toEqual({ from: '2026-03-09', to: '2026-03-15' })
    expect(resolveSalesPeriodRange('last30', today)).toEqual({ from: '2026-02-14', to: '2026-03-15' })
    expect(resolveSalesPeriodRange('thisMonth', today)).toEqual({ from: '2026-03-01', to: '2026-03-31' })
    expect(resolveSalesPeriodRange('lastMonth', today)).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(resolveSalesPeriodRange('thisYear', today)).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(resolveSalesPeriodRange('lastYear', today)).toEqual({ from: '2025-01-01', to: '2025-12-31' })
  })

  it('handles year and leap-year boundaries', () => {
    expect(resolveSalesPeriodRange('lastMonth', '2026-01-10')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(resolveSalesPeriodRange('yesterday', '2026-01-01')).toEqual({ from: '2025-12-31', to: '2025-12-31' })
    expect(resolveSalesPeriodRange('lastMonth', '2028-03-05')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('rejects incomplete or inverted custom ranges', () => {
    expect(resolveSalesPeriodRange('custom', '2026-03-15', { from: '2026-03-01', to: '2026-03-10' }))
      .toEqual({ from: '2026-03-01', to: '2026-03-10' })
    expect(resolveSalesPeriodRange('custom', '2026-03-15', { from: '2026-03-10', to: '2026-03-01' })).toBeNull()
    expect(resolveSalesPeriodRange('custom', '2026-03-15', { from: '2026-03-10' })).toBeNull()
    expect(resolveSalesPeriodRange('custom', '2026-03-15', null)).toBeNull()
  })

  it('takes "today" from the business timezone, with America/Bogota as fallback', () => {
    // 03:00Z is still the previous day in Bogota (UTC-5) and already the next in Tokyo.
    const now = new Date('2026-03-16T03:00:00.000Z')
    expect(buildSalesPeriodFilter('today', { now })).toEqual({
      preset: 'custom', from: '2026-03-15', to: '2026-03-15', timezone: 'America/Bogota'
    })
    expect(buildSalesPeriodFilter('today', { now, timezone: 'Asia/Tokyo' })).toEqual({
      preset: 'custom', from: '2026-03-16', to: '2026-03-16', timezone: 'Asia/Tokyo'
    })
    expect(buildSalesPeriodFilter('custom', { now })).toBeNull()
  })
})

describe('new presets', () => {
  it('resolves weeks (Monday first), the quarter and 15 days across month and year limits', () => {
    expect(resolveSalesPeriodRange('last15', '2026-12-29')).toEqual({ from: '2026-12-15', to: '2026-12-29' })
    expect(resolveSalesPeriodRange('last15', '2028-03-05')).toEqual({ from: '2028-02-20', to: '2028-03-05' })
    expect(resolveSalesPeriodRange('thisWeek', '2027-01-03')).toEqual({ from: '2026-12-28', to: '2027-01-03' })
    expect(resolveSalesPeriodRange('lastWeek', '2027-01-04')).toEqual({ from: '2026-12-28', to: '2027-01-03' })
    expect(resolveSalesPeriodRange('thisQuarter', '2026-02-10')).toEqual({ from: '2026-01-01', to: '2026-03-31' })
    expect(resolveSalesPeriodRange('thisQuarter', '2026-12-29')).toEqual({ from: '2026-10-01', to: '2026-12-31' })
  })
})

describe('corrections of older sales', () => {
  const corrected = trendOf([
    point('2026-12-01', { grossRevenue: 100, orders: 2 }),
    point('2026-12-02', { grossRevenue: -30, orders: 1, corrections: -50, correctionCount: 1 })
  ])

  it('keeps the real negative figure and says how much of it are corrections', () => {
    const model = buildSalesTrendModel(corrected)!
    expect(model.metrics.net.values).toEqual([100, -30])
    expect(model.corrections).toEqual([{ amount: 0, count: 0 }, { amount: -50, count: 1 }])
  })

  it('has no ticket or refund rate over a negative gross amount', () => {
    const model = buildSalesTrendModel(corrected)!
    expect(model.metrics.averageTicket.values).toEqual([50, null])
    expect(model.metrics.refundRate.values).toEqual([0, null])
  })

  it('reads a payload without the correction fields as none', () => {
    expect(buildSalesTrendModel(trendOf([point('2026-12-01')]))!.corrections).toEqual([{ amount: 0, count: 0 }])
  })
})

describe('buildSalesTrendInsights', () => {
  const trend = trendOf([
    point('2026-12-01', { grossRevenue: 10, orders: 1 }),
    point('2026-12-02'),
    point('2026-12-03', { grossRevenue: 40.01, orders: 3 }),
    point('2026-12-04', { grossRevenue: 5, orders: 1 }),
    point('2026-12-05', { grossRevenue: 1, orders: 1, status: 'open' }),
    point('2026-12-06', { status: 'future' })
  ])

  it('leaves out the interval in progress and counts the idle ones apart', () => {
    expect(buildSalesTrendInsights(trend, 'net')).toEqual({
      intervals: 4,
      idleIntervals: 1,
      best: { index: 2, value: 40.01 },
      worst: { index: 3, value: 5 },
      average: 13.75,
      median: 7.5
    })
  })

  it('has nothing to say about ratios, unavailable indicators or a single interval', () => {
    expect(buildSalesTrendInsights(trend, 'averageTicket')).toBeNull()
    expect(buildSalesTrendInsights(trend, 'cogs')).toBeNull()
    expect(buildSalesTrendInsights(trendOf([point('2026-12-01', { grossRevenue: 10, orders: 1 })]), 'net')).toBeNull()
    expect(buildSalesTrendInsights(null, 'net')).toBeNull()
  })

  it('names no best or worst without activity', () => {
    expect(buildSalesTrendInsights(trendOf([point('2026-12-01'), point('2026-12-02')]), 'net')).toMatchObject({ best: null, worst: null, idleIntervals: 2, average: 0 })
  })

  it('does not call a week cut by the period the worst one', () => {
    const weeks = ['2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19'].map((bucket, index) => (
      point(bucket, { grossRevenue: index === 0 ? 4 : 7 + index, orders: 1 })
    ))
    const quarter: SalesTrend = {
      ...trendOf(weeks), granularity: 'week', range: { startAt: '2026-10-01T05:00:00.000Z', endAt: '2026-10-26T05:00:00.000Z', timezone: 'America/Bogota' }
    }
    expect(buildSalesTrendInsights(quarter, 'net')).toMatchObject({ intervals: 3, worst: { index: 1, value: 8 }, best: { index: 3 }, average: 9 })
    const months = { ...quarter, granularity: 'month' as const, points: ['2026-10', '2026-11', '2026-12'].map((bucket) => point(bucket, { grossRevenue: 5, orders: 1 })), range: { startAt: '2026-10-15T05:00:00.000Z', endAt: '2027-01-01T05:00:00.000Z', timezone: 'America/Bogota' } }
    expect(buildSalesTrendInsights(months, 'net')?.intervals).toBe(2)
  })
})
